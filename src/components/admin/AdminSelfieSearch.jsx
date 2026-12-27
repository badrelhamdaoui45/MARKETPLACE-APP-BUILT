import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import {
    loadFaceModels,
    loadImageFromUrl,
    loadImageFromFile,
    detectFacesInImage,
    detectSelfieFace,
    clusterDetectedFaces,
    matchSelfieAgainstFaces,
} from '../../lib/faceRecognition';
import Button from '../ui/Button';
import {
    ScanFace,
    Users,
    Camera,
    Upload,
    Search,
    CheckCircle,
    AlertTriangle,
    Loader2,
    Save,
    Database,
    X,
    RefreshCw,
} from 'lucide-react';

const AdminSelfieSearch = () => {
    const [albums, setAlbums] = useState([]);
    const [selectedAlbumId, setSelectedAlbumId] = useState('');
    const [albumPhotos, setAlbumPhotos] = useState([]);
    const [loadingAlbums, setLoadingAlbums] = useState(true);
    const [loadingPhotos, setLoadingPhotos] = useState(false);

    // Model & scanning state
    const [modelsReady, setModelsReady] = useState(false);
    const [loadingModels, setLoadingModels] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [progress, setProgress] = useState({ current: 0, total: 0, currentTitle: '', failed: 0 });
    const [indexedFaces, setIndexedFaces] = useState([]);
    const [clusters, setClusters] = useState([]);
    const [selectedCluster, setSelectedCluster] = useState(null);
    const [threshold, setThreshold] = useState(0.52);

    // DB save/load state
    const [savingDb, setSavingDb] = useState(false);
    const [loadingDb, setLoadingDb] = useState(false);
    const [statusMessage, setStatusMessage] = useState(null);

    // Selfie search state
    const [selfieFile, setSelfieFile] = useState(null);
    const [selfiePreviewUrl, setSelfiePreviewUrl] = useState(null);
    const [selfieCropUrl, setSelfieCropUrl] = useState(null);
    const [searchingSelfie, setSearchingSelfie] = useState(false);
    const [searchResults, setSearchResults] = useState(null);
    const [selfieThreshold, setSelfieThreshold] = useState(0.55);

    const selfieInputRef = useRef(null);
    const cameraInputRef = useRef(null);

    useEffect(() => {
        fetchAlbums();
        return () => {
            if (selfiePreviewUrl) URL.revokeObjectURL(selfiePreviewUrl);
        };
    }, []);

    // Re-cluster immediately whenever the threshold slider changes
    useEffect(() => {
        if (indexedFaces.length > 0) {
            const grouped = clusterDetectedFaces(indexedFaces, threshold);
            setClusters(grouped);
            if (selectedCluster) {
                setSelectedCluster(null);
            }
        }
    }, [threshold]);

    const fetchAlbums = async () => {
        setLoadingAlbums(true);
        try {
            const { data, error } = await supabase
                .from('albums')
                .select('id, title, is_published, photographer_id, created_at')
                .order('created_at', { ascending: false });

            if (error) throw error;
            setAlbums(data || []);
            if (data && data.length > 0 && !selectedAlbumId) {
                setSelectedAlbumId(data[0].id);
            }
        } catch (err) {
            setStatusMessage({ type: 'error', text: `Failed to load albums: ${err.message}` });
        } finally {
            setLoadingAlbums(false);
        }
    };

    useEffect(() => {
        if (!selectedAlbumId) {
            setAlbumPhotos([]);
            return;
        }
        fetchAlbumPhotos(selectedAlbumId);
        setIndexedFaces([]);
        setClusters([]);
        setSelectedCluster(null);
        setSearchResults(null);
        setStatusMessage(null);
    }, [selectedAlbumId]);

    const fetchAlbumPhotos = async (albumId) => {
        setLoadingPhotos(true);
        try {
            const { data, error } = await supabase
                .from('photos')
                .select('id, title, original_url, watermarked_url, created_at')
                .eq('album_id', albumId)
                .order('created_at', { ascending: false });

            if (error) throw error;
            setAlbumPhotos(data || []);
        } catch (err) {
            setStatusMessage({ type: 'error', text: `Failed to load photos: ${err.message}` });
        } finally {
            setLoadingPhotos(false);
        }
    };

    const ensureModelsLoaded = async () => {
        if (modelsReady) return true;
        setLoadingModels(true);
        try {
            await loadFaceModels();
            setModelsReady(true);
            return true;
        } catch (err) {
            setStatusMessage({
                type: 'error',
                text: `Failed to load face-api models from /models: ${err.message}`,
            });
            return false;
        } finally {
            setLoadingModels(false);
        }
    };

    const handleClassifyAlbum = async () => {
        if (!albumPhotos.length) {
            setStatusMessage({ type: 'error', text: 'This album has no uploaded photos to scan.' });
            return;
        }

        const ready = await ensureModelsLoaded();
        if (!ready) return;

        setScanning(true);
        setStatusMessage(null);
        setSelectedCluster(null);
        setSearchResults(null);
        setProgress({ current: 0, total: albumPhotos.length, currentTitle: '', failed: 0 });

        const collectedFaces = [];
        let failed = 0;

        for (let i = 0; i < albumPhotos.length; i++) {
            const photo = albumPhotos[i];
            setProgress({
                current: i + 1,
                total: albumPhotos.length,
                currentTitle: photo.title || `Photo ${i + 1}`,
                failed,
            });

            try {
                // Prefer the unwatermarked original image for cleaner detection & face avatars
                let scanUrl = photo.watermarked_url;
                if (photo.original_url) {
                    const { data: signedData, error: signError } = await supabase.storage
                        .from('original-photos')
                        .createSignedUrl(photo.original_url, 600);
                    if (!signError && signedData?.signedUrl) {
                        scanUrl = signedData.signedUrl;
                    }
                }

                const img = await loadImageFromUrl(scanUrl);
                const detections = await detectFacesInImage(img, 0.45);
                for (const det of detections) {
                    collectedFaces.push({
                        photoId: photo.id,
                        photoUrl: photo.watermarked_url,
                        photoTitle: photo.title || 'Untitled',
                        descriptor: det.descriptor,
                        box: det.box,
                        bounding_box: det.bounding_box,
                        thumbnail: det.thumbnail,
                        score: det.score,
                    });
                }
            } catch (err) {
                failed++;
                console.warn(`[SelfieLab] Skipped photo ${photo.title}:`, err.message);
            }
        }

        setIndexedFaces(collectedFaces);
        const grouped = clusterDetectedFaces(collectedFaces, threshold);
        setClusters(grouped);
        setScanning(false);

        setStatusMessage({
            type: collectedFaces.length > 0 ? 'success' : 'warning',
            text:
                collectedFaces.length > 0
                    ? `Done! Found ${collectedFaces.length} face(s) across ${albumPhotos.length - failed} photo(s) and grouped them into ${grouped.length} person cluster(s).${failed ? ` (${failed} photo(s) failed to load.)` : ''}`
                    : `Scan finished, but no faces were detected across ${albumPhotos.length} photo(s).${failed ? ` (${failed} photo(s) failed to load — check CORS.)` : ''}`,
        });
    };

    const handleSaveToDatabase = async () => {
        if (!selectedAlbumId || clusters.length === 0) return;

        const album = albums.find((a) => a.id === selectedAlbumId);
        if (!album) return;

        setSavingDb(true);
        setStatusMessage(null);
        try {
            // Clear existing clusters for this album
            const { error: delError } = await supabase
                .from('face_clusters')
                .delete()
                .eq('album_id', selectedAlbumId);

            if (delError) throw delError;

            let descriptorColumnAvailable = true;

            for (const cluster of clusters) {
                const { data: savedCluster, error: clusterErr } = await supabase
                    .from('face_clusters')
                    .insert({
                        album_id: selectedAlbumId,
                        photographer_id: album.photographer_id,
                        label: cluster.label,
                        photo_count: cluster.photoCount,
                        thumbnail_url: cluster.thumbnail || cluster.photos[0]?.photoUrl || null,
                    })
                    .select('id')
                    .single();

                if (clusterErr) throw clusterErr;

                const faceRowsWithDesc = cluster.faces.map((f) => ({
                    photo_id: f.photoId,
                    face_cluster_id: savedCluster.id,
                    bounding_box: f.bounding_box,
                    confidence: Number(f.score?.toFixed(4) || 1.0),
                    descriptor: f.descriptor,
                }));

                if (descriptorColumnAvailable) {
                    const { error: insertErr } = await supabase
                        .from('photo_faces')
                        .insert(faceRowsWithDesc);

                    if (insertErr) {
                        if (insertErr.message?.includes('descriptor')) {
                            descriptorColumnAvailable = false;
                            const fallbackRows = faceRowsWithDesc.map((row) => ({
                                photo_id: row.photo_id,
                                face_cluster_id: row.face_cluster_id,
                                bounding_box: row.bounding_box,
                                confidence: row.confidence,
                            }));
                            const { error: fallbackErr } = await supabase
                                .from('photo_faces')
                                .insert(fallbackRows);
                            if (fallbackErr) throw fallbackErr;
                        } else {
                            throw insertErr;
                        }
                    }
                } else {
                    const fallbackRows = faceRowsWithDesc.map((row) => ({
                        photo_id: row.photo_id,
                        face_cluster_id: row.face_cluster_id,
                        bounding_box: row.bounding_box,
                        confidence: row.confidence,
                    }));
                    const { error: fallbackErr } = await supabase
                        .from('photo_faces')
                        .insert(fallbackRows);
                    if (fallbackErr) throw fallbackErr;
                }
            }

            setStatusMessage({
                type: descriptorColumnAvailable ? 'success' : 'warning',
                text: descriptorColumnAvailable
                    ? `Saved ${clusters.length} person cluster(s) and ${indexedFaces.length} face vector(s) to Supabase!`
                    : `Saved ${clusters.length} cluster(s), but photo_faces.descriptor column is missing. Run supabase/migration_face_api_descriptors.sql in SQL Editor to persist selfie search vectors.`,
            });
        } catch (err) {
            setStatusMessage({ type: 'error', text: `Failed to save clusters: ${err.message}` });
        } finally {
            setSavingDb(false);
        }
    };

    const handleLoadFromDatabase = async () => {
        if (!selectedAlbumId) return;
        setLoadingDb(true);
        setStatusMessage(null);
        try {
            const { data, error } = await supabase
                .from('face_clusters')
                .select(`
                    id,
                    label,
                    photo_count,
                    thumbnail_url,
                    photo_faces (
                        id,
                        photo_id,
                        bounding_box,
                        confidence,
                        descriptor,
                        photos (id, title, watermarked_url)
                    )
                `)
                .eq('album_id', selectedAlbumId)
                .order('photo_count', { ascending: false });

            if (error) throw error;

            if (!data || data.length === 0) {
                setStatusMessage({
                    type: 'warning',
                    text: 'No saved face clusters found for this album yet. Click "Run Face Classification" first.',
                });
                return;
            }

            const loadedFaces = [];
            const loadedClusters = data.map((c) => {
                const photoMap = new Map();
                const faces = (c.photo_faces || [])
                    .filter((pf) => pf.photos?.watermarked_url)
                    .map((pf) => {
                        const faceObj = {
                            photoId: pf.photo_id,
                            photoUrl: pf.photos.watermarked_url,
                            photoTitle: pf.photos.title || 'Untitled',
                            bounding_box: pf.bounding_box,
                            thumbnail: c.thumbnail_url,
                            score: pf.confidence || 1.0,
                            descriptor: Array.isArray(pf.descriptor) ? pf.descriptor : null,
                        };
                        if (faceObj.descriptor) loadedFaces.push(faceObj);
                        photoMap.set(pf.photo_id, {
                            photoId: faceObj.photoId,
                            photoUrl: faceObj.photoUrl,
                            photoTitle: faceObj.photoTitle,
                            bounding_box: faceObj.bounding_box,
                            thumbnail: c.thumbnail_url,
                        });
                        return faceObj;
                    });

                return {
                    id: c.id,
                    label: c.label || 'Person',
                    thumbnail: c.thumbnail_url,
                    faces,
                    photos: Array.from(photoMap.values()),
                    photoCount: photoMap.size,
                };
            });

            setClusters(loadedClusters);
            setIndexedFaces(loadedFaces);
            setSelectedCluster(null);
            setSearchResults(null);

            setStatusMessage({
                type: loadedFaces.length > 0 ? 'success' : 'warning',
                text:
                    loadedFaces.length > 0
                        ? `Loaded ${loadedClusters.length} saved cluster(s) with ${loadedFaces.length} searchable face vector(s).`
                        : `Loaded ${loadedClusters.length} saved cluster(s), but no face descriptors were stored yet. Re-run classification & save after running migration_face_api_descriptors.sql.`,
            });
        } catch (err) {
            if (err.message?.includes('descriptor')) {
                setStatusMessage({
                    type: 'warning',
                    text: 'The photo_faces.descriptor column does not exist yet. Run supabase/migration_face_api_descriptors.sql in SQL Editor, or scan directly in the browser.',
                });
            } else {
                setStatusMessage({ type: 'error', text: `Failed to load saved clusters: ${err.message}` });
            }
        } finally {
            setLoadingDb(false);
        }
    };

    const handleSelfieSelected = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (selfiePreviewUrl) URL.revokeObjectURL(selfiePreviewUrl);
        setSelfieFile(file);
        setSelfiePreviewUrl(URL.createObjectURL(file));
        setSelfieCropUrl(null);
        setSearchResults(null);
    };

    const handleSearchBySelfie = async () => {
        if (!selfieFile) {
            setStatusMessage({ type: 'error', text: 'Please upload or take a selfie image first.' });
            return;
        }
        if (indexedFaces.length === 0) {
            setStatusMessage({
                type: 'warning',
                text: 'No face vectors indexed yet. Run "Run Face Classification" (or load saved clusters) first.',
            });
            return;
        }

        const ready = await ensureModelsLoaded();
        if (!ready) return;

        setSearchingSelfie(true);
        setStatusMessage(null);
        let tempUrl = null;
        try {
            const { img, objectUrl } = await loadImageFromFile(selfieFile);
            tempUrl = objectUrl;
            const selfieFace = await detectSelfieFace(img);

            if (!selfieFace) {
                setSearchResults([]);
                setStatusMessage({
                    type: 'warning',
                    text: 'No face was detected in the selfie image. Try a clearer, well-lit front-facing photo.',
                });
                return;
            }

            setSelfieCropUrl(selfieFace.thumbnail);
            const matches = matchSelfieAgainstFaces(
                selfieFace.descriptor,
                indexedFaces,
                selfieThreshold
            );
            setSearchResults(matches);
        } catch (err) {
            setStatusMessage({ type: 'error', text: `Selfie search failed: ${err.message}` });
        } finally {
            if (tempUrl) URL.revokeObjectURL(tempUrl);
            setSearchingSelfie(false);
        }
    };

    const clearSelfie = () => {
        if (selfiePreviewUrl) URL.revokeObjectURL(selfiePreviewUrl);
        setSelfieFile(null);
        setSelfiePreviewUrl(null);
        setSelfieCropUrl(null);
        setSearchResults(null);
        if (selfieInputRef.current) selfieInputRef.current.value = '';
        if (cameraInputRef.current) cameraInputRef.current.value = '';
    };

    const progressPercent =
        progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

    return (
        <div className="selfie-lab-container">
            <div className="selfie-lab-header">
                <div>
                    <div className="selfie-lab-badge">
                        <ScanFace size={14} /> OWNER BETA · FREE BROWSER AI (face-api.js)
                    </div>
                    <h2>Selfie Face Search &amp; Classification Lab</h2>
                    <p>
                        Runs 100% locally in your browser using <code>@vladmandic/face-api</code> — zero API fees,
                        zero external GPU servers. Test here before exposing to photographers and runners.
                    </p>
                </div>
            </div>

            {statusMessage && (
                <div className={`selfie-status-banner ${statusMessage.type}`}>
                    {statusMessage.type === 'success' ? (
                        <CheckCircle size={18} />
                    ) : (
                        <AlertTriangle size={18} />
                    )}
                    <span>{statusMessage.text}</span>
                    <button type="button" onClick={() => setStatusMessage(null)} className="status-close">
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* STEP 1: SELECT ALBUM & CLASSIFY FACES */}
            <div className="selfie-card">
                <div className="selfie-card-header">
                    <div className="step-num">1</div>
                    <div>
                        <h3>Classify Faces in an Album</h3>
                        <p>Detects every face in the album&apos;s photos and groups matching faces with all their pictures.</p>
                    </div>
                </div>

                <div className="selfie-controls-row">
                    <div className="selfie-field">
                        <label>Select Album</label>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <select
                                value={selectedAlbumId}
                                onChange={(e) => setSelectedAlbumId(e.target.value)}
                                disabled={loadingAlbums || scanning}
                                className="selfie-select"
                            >
                                {albums.length === 0 && <option value="">No albums found</option>}
                                {albums.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.title} {a.is_published ? '(Published)' : '(Draft)'}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                className="icon-refresh-btn"
                                onClick={fetchAlbums}
                                title="Refresh albums"
                                disabled={scanning}
                            >
                                <RefreshCw size={16} />
                            </button>
                        </div>
                        <span className="field-hint">
                            {loadingPhotos
                                ? 'Loading photos...'
                                : `${albumPhotos.length} photo(s) in this album`}
                        </span>
                    </div>

                    <div className="selfie-field slider-field">
                        <label>
                            Grouping Strictness: <strong>{threshold.toFixed(2)}</strong>
                        </label>
                        <input
                            type="range"
                            min="0.40"
                            max="0.65"
                            step="0.01"
                            value={threshold}
                            onChange={(e) => setThreshold(parseFloat(e.target.value))}
                            disabled={scanning}
                        />
                        <div className="slider-labels">
                            <span>Strict (0.40)</span>
                            <span>Balanced (0.52)</span>
                            <span>Relaxed (0.65)</span>
                        </div>
                    </div>
                </div>

                <div className="selfie-action-row">
                    <Button
                        onClick={handleClassifyAlbum}
                        disabled={scanning || loadingModels || !albumPhotos.length}
                        style={{ background: '#F5A623', borderColor: '#F5A623', color: '#fff' }}
                    >
                        {loadingModels ? (
                            <>
                                <Loader2 size={16} className="spin" /> Loading AI Models...
                            </>
                        ) : scanning ? (
                            <>
                                <Loader2 size={16} className="spin" /> Scanning ({progress.current}/{progress.total})
                            </>
                        ) : (
                            <>
                                <ScanFace size={16} /> Run Face Classification
                            </>
                        )}
                    </Button>

                    <Button
                        variant="outline"
                        onClick={handleLoadFromDatabase}
                        disabled={scanning || loadingDb || !selectedAlbumId}
                    >
                        {loadingDb ? <Loader2 size={16} className="spin" /> : <Database size={16} />}
                        Load Saved Clusters
                    </Button>

                    <Button
                        variant="outline"
                        onClick={handleSaveToDatabase}
                        disabled={scanning || savingDb || clusters.length === 0}
                    >
                        {savingDb ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
                        Save Clusters to DB
                    </Button>
                </div>

                {scanning && (
                    <div className="selfie-progress-box">
                        <div className="selfie-progress-meta">
                            <span>
                                Scanning <strong>{progress.currentTitle}</strong>
                            </span>
                            <span>{progressPercent}%</span>
                        </div>
                        <div className="selfie-progress-track">
                            <div
                                className="selfie-progress-fill"
                                style={{ width: `${progressPercent}%` }}
                            />
                        </div>
                    </div>
                )}

                {/* Stats Summary */}
                {(indexedFaces.length > 0 || clusters.length > 0) && (
                    <div className="selfie-stats-strip">
                        <div>
                            <strong>{albumPhotos.length}</strong>
                            <span>Album Photos</span>
                        </div>
                        <div>
                            <strong>{indexedFaces.length}</strong>
                            <span>Faces Indexed</span>
                        </div>
                        <div>
                            <strong>{clusters.length}</strong>
                            <span>Unique People</span>
                        </div>
                    </div>
                )}

                {/* Detected Person Clusters */}
                {clusters.length > 0 && (
                    <div className="clusters-section">
                        <h4>
                            <Users size={16} /> Detected People ({clusters.length}) — click to view all photos
                        </h4>
                        <div className="clusters-grid">
                            {clusters.map((cluster) => (
                                <button
                                    type="button"
                                    key={cluster.id}
                                    className={`cluster-card ${selectedCluster?.id === cluster.id ? 'active' : ''}`}
                                    onClick={() =>
                                        setSelectedCluster((prev) =>
                                            prev?.id === cluster.id ? null : cluster
                                        )
                                    }
                                >
                                    <div className="cluster-avatar">
                                        {cluster.thumbnail ? (
                                            <img src={cluster.thumbnail} alt={cluster.label} />
                                        ) : (
                                            <Users size={22} />
                                        )}
                                    </div>
                                    <div className="cluster-label">{cluster.label}</div>
                                    <div className="cluster-count">
                                        {cluster.photoCount} photo{cluster.photoCount !== 1 ? 's' : ''}
                                    </div>
                                </button>
                            ))}
                        </div>

                        {selectedCluster && (
                            <div className="cluster-photos-panel">
                                <div className="cluster-photos-header">
                                    <h5>
                                        {selectedCluster.label} — {selectedCluster.photoCount} picture
                                        {selectedCluster.photoCount !== 1 ? 's' : ''}
                                    </h5>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedCluster(null)}
                                        className="close-panel-btn"
                                    >
                                        <X size={16} /> Close
                                    </button>
                                </div>
                                <div className="matched-photos-grid">
                                    {selectedCluster.photos.map((photo) => (
                                        <a
                                            key={photo.photoId}
                                            href={photo.photoUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="matched-photo-card"
                                        >
                                            <img src={photo.photoUrl} alt={photo.photoTitle} loading="lazy" />
                                            <span className="matched-photo-title">{photo.photoTitle}</span>
                                        </a>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* STEP 2: SEARCH BY SELFIE */}
            <div className="selfie-card">
                <div className="selfie-card-header">
                    <div className="step-num">2</div>
                    <div>
                        <h3>Test Search by Selfie</h3>
                        <p>
                            Upload or take a selfie photo to find every matching picture in the classified album.
                            The selfie stays only in your browser and is never uploaded or saved.
                        </p>
                    </div>
                </div>

                <div className="selfie-search-layout">
                    <div className="selfie-upload-zone">
                        {selfiePreviewUrl ? (
                            <div className="selfie-preview-wrap">
                                <img src={selfiePreviewUrl} alt="Selfie preview" className="selfie-preview-img" />
                                {selfieCropUrl && (
                                    <div className="selfie-crop-badge">
                                        <img src={selfieCropUrl} alt="Detected face" />
                                        <span>Face detected</span>
                                    </div>
                                )}
                                <button type="button" className="remove-selfie-btn" onClick={clearSelfie}>
                                    <X size={16} />
                                </button>
                            </div>
                        ) : (
                            <div className="selfie-empty-drop">
                                <ScanFace size={36} color="#94a3b8" />
                                <p>Choose a clear front-facing selfie</p>
                                <div className="selfie-upload-buttons">
                                    <Button
                                        variant="outline"
                                        type="button"
                                        onClick={() => selfieInputRef.current?.click()}
                                    >
                                        <Upload size={16} /> Upload Selfie
                                    </Button>
                                    <Button
                                        variant="outline"
                                        type="button"
                                        onClick={() => cameraInputRef.current?.click()}
                                    >
                                        <Camera size={16} /> Take Photo
                                    </Button>
                                </div>
                            </div>
                        )}

                        <input
                            ref={selfieInputRef}
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={handleSelfieSelected}
                        />
                        <input
                            ref={cameraInputRef}
                            type="file"
                            accept="image/*"
                            capture="user"
                            hidden
                            onChange={handleSelfieSelected}
                        />
                    </div>

                    <div className="selfie-search-controls">
                        <div className="selfie-field">
                            <label>
                                Selfie Match Distance Threshold: <strong>{selfieThreshold.toFixed(2)}</strong>
                            </label>
                            <input
                                type="range"
                                min="0.40"
                                max="0.65"
                                step="0.01"
                                value={selfieThreshold}
                                onChange={(e) => setSelfieThreshold(parseFloat(e.target.value))}
                            />
                            <div className="slider-labels">
                                <span>Very Strict (0.40)</span>
                                <span>Default (0.55)</span>
                                <span>Broad (0.65)</span>
                            </div>
                        </div>

                        <Button
                            onClick={handleSearchBySelfie}
                            disabled={searchingSelfie || !selfieFile || indexedFaces.length === 0}
                            style={{ background: '#0A162B', borderColor: '#0A162B', color: '#fff', width: '100%', justifyContent: 'center' }}
                        >
                            {searchingSelfie ? (
                                <>
                                    <Loader2 size={16} className="spin" /> Searching Faces...
                                </>
                            ) : (
                                <>
                                    <Search size={16} /> Find Matching Photos
                                </>
                            )}
                        </Button>

                        {indexedFaces.length === 0 && (
                            <p className="field-hint">
                                Tip: Run <strong>Run Face Classification</strong> in Step 1 first so there are face
                                vectors to match against.
                            </p>
                        )}
                    </div>
                </div>

                {searchResults !== null && (
                    <div className="search-results-section">
                        <h4>
                            Matching Photos ({searchResults.length})
                        </h4>
                        {searchResults.length === 0 ? (
                            <div className="no-matches-box">
                                No matching photos found at threshold {selfieThreshold.toFixed(2)}. Try moving the
                                slider slightly higher (e.g. 0.58–0.62) or using a clearer selfie.
                            </div>
                        ) : (
                            <div className="matched-photos-grid">
                                {searchResults.map((match) => (
                                    <a
                                        key={match.photoId}
                                        href={match.photoUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="matched-photo-card"
                                    >
                                        <span className="similarity-pill">{match.similarity}% match</span>
                                        <img src={match.photoUrl} alt={match.photoTitle} loading="lazy" />
                                        <span className="matched-photo-title">
                                            {match.photoTitle} (dist {match.distance.toFixed(2)})
                                        </span>
                                    </a>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            <style>{`
                .selfie-lab-container {
                    display: flex;
                    flex-direction: column;
                    gap: 1.5rem;
                    max-width: 1100px;
                }

                .selfie-lab-header {
                    background: linear-gradient(135deg, #0A162B 0%, #162a4c 100%);
                    color: #ffffff;
                    padding: 1.75rem 2rem;
                    border-radius: 16px;
                }

                .selfie-lab-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.4rem;
                    background: rgba(245, 166, 35, 0.2);
                    color: #fbbf24;
                    border: 1px solid rgba(245, 166, 35, 0.4);
                    padding: 0.25rem 0.7rem;
                    border-radius: 999px;
                    font-size: 0.72rem;
                    font-weight: 800;
                    letter-spacing: 0.04em;
                    margin-bottom: 0.75rem;
                }

                .selfie-lab-header h2 {
                    margin: 0 0 0.4rem;
                    font-size: 1.5rem;
                    font-weight: 800;
                    color: #ffffff;
                }

                .selfie-lab-header p {
                    margin: 0;
                    font-size: 0.92rem;
                    color: #cbd5e1;
                    max-width: 720px;
                }

                .selfie-lab-header code {
                    background: rgba(255, 255, 255, 0.12);
                    padding: 2px 6px;
                    border-radius: 5px;
                    font-size: 0.85em;
                }

                .selfie-status-banner {
                    display: flex;
                    align-items: center;
                    gap: 0.75rem;
                    padding: 0.9rem 1.1rem;
                    border-radius: 12px;
                    font-size: 0.9rem;
                    font-weight: 600;
                }

                .selfie-status-banner.success {
                    background: #ecfdf5;
                    color: #065f46;
                    border: 1px solid #a7f3d0;
                }

                .selfie-status-banner.warning {
                    background: #fffbeb;
                    color: #92400e;
                    border: 1px solid #fcd34d;
                }

                .selfie-status-banner.error {
                    background: #fef2f2;
                    color: #991b1b;
                    border: 1px solid #fecaca;
                }

                .status-close {
                    margin-left: auto;
                    background: none;
                    border: none;
                    cursor: pointer;
                    color: inherit;
                    display: flex;
                    padding: 2px;
                }

                .selfie-card {
                    background: #ffffff;
                    border: 1px solid #e2e8f0;
                    border-radius: 16px;
                    padding: 1.5rem;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
                }

                .selfie-card-header {
                    display: flex;
                    align-items: flex-start;
                    gap: 1rem;
                    margin-bottom: 1.25rem;
                }

                .step-num {
                    width: 32px;
                    height: 32px;
                    border-radius: 50%;
                    background: #F5A623;
                    color: #ffffff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-weight: 800;
                    flex-shrink: 0;
                }

                .selfie-card-header h3 {
                    margin: 0 0 0.25rem;
                    font-size: 1.15rem;
                    font-weight: 700;
                    color: #0f172a;
                }

                .selfie-card-header p {
                    margin: 0;
                    font-size: 0.88rem;
                    color: #64748b;
                }

                .selfie-controls-row {
                    display: grid;
                    grid-template-columns: 1.2fr 1fr;
                    gap: 1.5rem;
                    margin-bottom: 1.25rem;
                }

                .selfie-field {
                    display: flex;
                    flex-direction: column;
                    gap: 0.45rem;
                }

                .selfie-field label {
                    font-size: 0.85rem;
                    font-weight: 700;
                    color: #334155;
                }

                .selfie-select {
                    flex: 1;
                    padding: 0.65rem 0.9rem;
                    border: 1.5px solid #cbd5e1;
                    border-radius: 10px;
                    font-size: 0.9rem;
                    background: #fff;
                    color: #0f172a;
                }

                .icon-refresh-btn {
                    width: 40px;
                    border: 1.5px solid #cbd5e1;
                    background: #f8fafc;
                    border-radius: 10px;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #475569;
                }

                .icon-refresh-btn:hover {
                    border-color: #F5A623;
                    color: #b45309;
                }

                .field-hint {
                    font-size: 0.78rem;
                    color: #64748b;
                    margin: 0;
                }

                .slider-labels {
                    display: flex;
                    justify-content: space-between;
                    font-size: 0.72rem;
                    color: #94a3b8;
                }

                .selfie-action-row {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 0.75rem;
                }

                .selfie-action-row button {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.45rem;
                }

                .selfie-progress-box {
                    margin-top: 1.25rem;
                    padding: 1rem;
                    background: #f8fafc;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                }

                .selfie-progress-meta {
                    display: flex;
                    justify-content: space-between;
                    font-size: 0.85rem;
                    color: #334155;
                    margin-bottom: 0.5rem;
                }

                .selfie-progress-track {
                    width: 100%;
                    height: 10px;
                    background: #e2e8f0;
                    border-radius: 999px;
                    overflow: hidden;
                }

                .selfie-progress-fill {
                    height: 100%;
                    background: linear-gradient(90deg, #F5A623, #fb923c);
                    transition: width 0.2s ease;
                }

                .selfie-stats-strip {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 1rem;
                    margin-top: 1.25rem;
                }

                .selfie-stats-strip > div {
                    background: #f8fafc;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    padding: 0.9rem;
                    text-align: center;
                }

                .selfie-stats-strip strong {
                    display: block;
                    font-size: 1.5rem;
                    font-weight: 800;
                    color: #0A162B;
                }

                .selfie-stats-strip span {
                    font-size: 0.78rem;
                    color: #64748b;
                    font-weight: 600;
                }

                .clusters-section {
                    margin-top: 1.5rem;
                    padding-top: 1.25rem;
                    border-top: 1px solid #e2e8f0;
                }

                .clusters-section h4 {
                    display: flex;
                    align-items: center;
                    gap: 0.5rem;
                    margin: 0 0 1rem;
                    font-size: 0.98rem;
                    color: #0f172a;
                }

                .clusters-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
                    gap: 0.9rem;
                }

                .cluster-card {
                    background: #f8fafc;
                    border: 2px solid #e2e8f0;
                    border-radius: 14px;
                    padding: 0.75rem;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 0.45rem;
                    cursor: pointer;
                    transition: all 0.2s;
                }

                .cluster-card:hover {
                    border-color: #F5A623;
                    transform: translateY(-2px);
                }

                .cluster-card.active {
                    border-color: #F5A623;
                    background: #fffbeb;
                }

                .cluster-avatar {
                    width: 68px;
                    height: 68px;
                    border-radius: 50%;
                    overflow: hidden;
                    background: #e2e8f0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #64748b;
                }

                .cluster-avatar img {
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                }

                .cluster-label {
                    font-size: 0.85rem;
                    font-weight: 700;
                    color: #0f172a;
                }

                .cluster-count {
                    font-size: 0.75rem;
                    color: #64748b;
                    font-weight: 600;
                }

                .cluster-photos-panel {
                    margin-top: 1.25rem;
                    padding: 1.1rem;
                    background: #f8fafc;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                }

                .cluster-photos-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 0.9rem;
                }

                .cluster-photos-header h5 {
                    margin: 0;
                    font-size: 0.95rem;
                    font-weight: 700;
                    color: #0f172a;
                }

                .close-panel-btn {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.25rem;
                    border: 1px solid #cbd5e1;
                    background: #fff;
                    border-radius: 8px;
                    padding: 0.3rem 0.65rem;
                    font-size: 0.78rem;
                    cursor: pointer;
                    color: #475569;
                }

                .selfie-search-layout {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 1.5rem;
                    align-items: start;
                }

                .selfie-upload-zone {
                    border: 2px dashed #cbd5e1;
                    border-radius: 14px;
                    background: #f8fafc;
                    min-height: 210px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 1rem;
                }

                .selfie-empty-drop {
                    text-align: center;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 0.75rem;
                }

                .selfie-empty-drop p {
                    margin: 0;
                    font-size: 0.9rem;
                    color: #64748b;
                    font-weight: 600;
                }

                .selfie-upload-buttons {
                    display: flex;
                    gap: 0.6rem;
                    flex-wrap: wrap;
                    justify-content: center;
                }

                .selfie-upload-buttons button {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.4rem;
                }

                .selfie-preview-wrap {
                    position: relative;
                    display: inline-block;
                }

                .selfie-preview-img {
                    max-height: 220px;
                    max-width: 100%;
                    border-radius: 12px;
                    object-fit: cover;
                    display: block;
                }

                .selfie-crop-badge {
                    position: absolute;
                    bottom: 8px;
                    left: 8px;
                    display: flex;
                    align-items: center;
                    gap: 0.4rem;
                    background: rgba(10, 22, 43, 0.85);
                    color: #fff;
                    padding: 4px 8px 4px 4px;
                    border-radius: 999px;
                    font-size: 0.72rem;
                    font-weight: 700;
                }

                .selfie-crop-badge img {
                    width: 26px;
                    height: 26px;
                    border-radius: 50%;
                    object-fit: cover;
                }

                .remove-selfie-btn {
                    position: absolute;
                    top: 8px;
                    right: 8px;
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border: none;
                    background: rgba(15, 23, 42, 0.75);
                    color: #fff;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    cursor: pointer;
                }

                .selfie-search-controls {
                    display: flex;
                    flex-direction: column;
                    gap: 1.1rem;
                }

                .search-results-section {
                    margin-top: 1.5rem;
                    padding-top: 1.25rem;
                    border-top: 1px solid #e2e8f0;
                }

                .search-results-section h4 {
                    margin: 0 0 1rem;
                    font-size: 1rem;
                    color: #0f172a;
                }

                .no-matches-box {
                    padding: 1.25rem;
                    background: #f8fafc;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    color: #64748b;
                    font-size: 0.9rem;
                    text-align: center;
                }

                .matched-photos-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
                    gap: 0.9rem;
                }

                .matched-photo-card {
                    position: relative;
                    display: flex;
                    flex-direction: column;
                    border-radius: 10px;
                    overflow: hidden;
                    border: 1px solid #e2e8f0;
                    background: #fff;
                    text-decoration: none;
                    color: #0f172a;
                    transition: transform 0.2s, box-shadow 0.2s;
                }

                .matched-photo-card:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
                }

                .matched-photo-card img {
                    width: 100%;
                    aspect-ratio: 4 / 3;
                    object-fit: cover;
                    display: block;
                }

                .matched-photo-title {
                    padding: 0.45rem 0.6rem;
                    font-size: 0.72rem;
                    color: #475569;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .similarity-pill {
                    position: absolute;
                    top: 6px;
                    right: 6px;
                    background: #10b981;
                    color: #fff;
                    font-size: 0.7rem;
                    font-weight: 800;
                    padding: 2px 7px;
                    border-radius: 999px;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
                }

                .spin {
                    animation: selfieSpin 0.9s linear infinite;
                }

                @keyframes selfieSpin {
                    from { transform: rotate(0deg); }
                    to { transform: rotate(360deg); }
                }

                @media (max-width: 768px) {
                    .selfie-controls-row,
                    .selfie-search-layout {
                        grid-template-columns: 1fr;
                    }

                    .selfie-stats-strip {
                        grid-template-columns: repeat(3, 1fr);
                        gap: 0.5rem;
                    }
                }
            `}</style>
        </div>
    );
};

export default AdminSelfieSearch;
