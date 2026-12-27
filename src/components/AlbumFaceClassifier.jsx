import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import {
    loadFaceModels,
    loadImageFromUrl,
    detectFacesInImage,
    clusterDetectedFaces,
} from '../lib/faceRecognition';
import Button from './ui/Button';
import { ScanFace, Users, Loader2, Save, Database, CheckCircle, AlertTriangle, X, Eye, EyeOff } from 'lucide-react';

const AlbumFaceClassifier = ({ album, photos }) => {
    const [modelsReady, setModelsReady] = useState(false);
    const [loadingModels, setLoadingModels] = useState(false);
    const [scanning, setScanning] = useState(false);
    const [progress, setProgress] = useState({ current: 0, total: 0, currentTitle: '' });
    const [indexedFaces, setIndexedFaces] = useState([]);
    const [clusters, setClusters] = useState([]);
    const [selectedCluster, setSelectedCluster] = useState(null);
    const [threshold, setThreshold] = useState(0.52);
    const [savingDb, setSavingDb] = useState(false);
    const [loadingDb, setLoadingDb] = useState(false);
    const [showFacesPublic, setShowFacesPublic] = useState(Boolean(album?.show_faces_public));
    const [togglingPublic, setTogglingPublic] = useState(false);
    const [status, setStatus] = useState(null);

    useEffect(() => {
        setShowFacesPublic(Boolean(album?.show_faces_public));
    }, [album?.id, album?.show_faces_public]);

    const handleToggleShowFacesPublic = async (nextValue) => {
        if (!album?.id) return;
        setTogglingPublic(true);
        setStatus(null);
        try {
            const { error } = await supabase
                .from('albums')
                .update({ show_faces_public: nextValue })
                .eq('id', album.id);

            if (error) throw error;
            setShowFacesPublic(nextValue);
            setStatus({
                type: 'success',
                text: nextValue
                    ? 'Detected faces are now visible on the public album page!'
                    : 'Detected faces are now hidden from the public album page.',
            });
        } catch (err) {
            if (err.message?.includes('show_faces_public')) {
                setStatus({
                    type: 'warning',
                    text: 'Missing show_faces_public column on albums. Run supabase/migration_face_api_descriptors.sql in SQL Editor first.',
                });
            } else {
                setStatus({ type: 'error', text: `Could not update visibility: ${err.message}` });
            }
        } finally {
            setTogglingPublic(false);
        }
    };

    useEffect(() => {
        if (indexedFaces.length > 0) {
            setClusters(clusterDetectedFaces(indexedFaces, threshold));
            setSelectedCluster(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [threshold]);

    const ensureModels = async () => {
        if (modelsReady) return true;
        setLoadingModels(true);
        try {
            await loadFaceModels();
            setModelsReady(true);
            return true;
        } catch (err) {
            setStatus({ type: 'error', text: `Could not load face AI models: ${err.message}` });
            return false;
        } finally {
            setLoadingModels(false);
        }
    };

    const handleClassify = async () => {
        if (!photos?.length) {
            setStatus({ type: 'warning', text: 'Upload photos to this album before running face classification.' });
            return;
        }
        if (!(await ensureModels())) return;

        setScanning(true);
        setStatus(null);
        setSelectedCluster(null);
        setProgress({ current: 0, total: photos.length, currentTitle: '' });

        const collected = [];
        let failed = 0;

        for (let i = 0; i < photos.length; i++) {
            const photo = photos[i];
            setProgress({ current: i + 1, total: photos.length, currentTitle: photo.title || `Photo ${i + 1}` });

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
                    collected.push({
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
                console.warn(`[FaceClassifier] Skipped ${photo.title}:`, err.message);
            }
        }

        setIndexedFaces(collected);
        const grouped = clusterDetectedFaces(collected, threshold);
        setClusters(grouped);
        setScanning(false);

        setStatus({
            type: collected.length > 0 ? 'success' : 'warning',
            text:
                collected.length > 0
                    ? `Found ${collected.length} face(s) grouped into ${grouped.length} person cluster(s).${failed ? ` (${failed} photo(s) skipped.)` : ''}`
                    : `No faces detected in ${photos.length} photo(s).${failed ? ` (${failed} failed to load.)` : ''}`,
        });
    };

    const handleSave = async () => {
        if (!album?.id || clusters.length === 0) return;
        setSavingDb(true);
        setStatus(null);

        try {
            const { error: delError } = await supabase
                .from('face_clusters')
                .delete()
                .eq('album_id', album.id);
            if (delError) throw delError;

            let hasDescriptorCol = true;
            for (const cluster of clusters) {
                const { data: savedCluster, error: clusterErr } = await supabase
                    .from('face_clusters')
                    .insert({
                        album_id: album.id,
                        photographer_id: album.photographer_id,
                        label: cluster.label,
                        photo_count: cluster.photoCount,
                        thumbnail_url: cluster.thumbnail || cluster.photos[0]?.photoUrl || null,
                    })
                    .select('id')
                    .single();
                if (clusterErr) throw clusterErr;

                const rowsWithDesc = cluster.faces.map((f) => ({
                    photo_id: f.photoId,
                    face_cluster_id: savedCluster.id,
                    bounding_box: f.bounding_box,
                    confidence: Number(f.score?.toFixed(4) || 1.0),
                    descriptor: f.descriptor,
                }));

                if (hasDescriptorCol) {
                    const { error: insErr } = await supabase.from('photo_faces').insert(rowsWithDesc);
                    if (insErr) {
                        if (insErr.message?.includes('descriptor')) {
                            hasDescriptorCol = false;
                            const fallback = rowsWithDesc.map((r) => ({
                                photo_id: r.photo_id,
                                face_cluster_id: r.face_cluster_id,
                                bounding_box: r.bounding_box,
                                confidence: r.confidence,
                            }));
                            const { error: fbErr } = await supabase.from('photo_faces').insert(fallback);
                            if (fbErr) throw fbErr;
                        } else {
                            throw insErr;
                        }
                    }
                } else {
                    const fallback = rowsWithDesc.map((r) => ({
                        photo_id: r.photo_id,
                        face_cluster_id: r.face_cluster_id,
                        bounding_box: r.bounding_box,
                        confidence: r.confidence,
                    }));
                    const { error: fbErr } = await supabase.from('photo_faces').insert(fallback);
                    if (fbErr) throw fbErr;
                }
            }

            setStatus({
                type: hasDescriptorCol ? 'success' : 'warning',
                text: hasDescriptorCol
                    ? `Saved ${clusters.length} person cluster(s) with face vectors to the database!`
                    : `Saved ${clusters.length} cluster(s), but face descriptor column is missing in Supabase.`,
            });
        } catch (err) {
            setStatus({ type: 'error', text: `Save failed: ${err.message}` });
        } finally {
            setSavingDb(false);
        }
    };

    const handleLoad = async () => {
        if (!album?.id) return;
        setLoadingDb(true);
        setStatus(null);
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
                .eq('album_id', album.id)
                .order('photo_count', { ascending: false });

            if (error) throw error;
            if (!data?.length) {
                setStatus({ type: 'warning', text: 'No saved face clusters yet for this album.' });
                return;
            }

            const facesAll = [];
            const loaded = data.map((c) => {
                const map = new Map();
                const faces = (c.photo_faces || [])
                    .filter((pf) => pf.photos?.watermarked_url)
                    .map((pf) => {
                        const obj = {
                            photoId: pf.photo_id,
                            photoUrl: pf.photos.watermarked_url,
                            photoTitle: pf.photos.title || 'Untitled',
                            bounding_box: pf.bounding_box,
                            thumbnail: c.thumbnail_url,
                            score: pf.confidence || 1.0,
                            descriptor: Array.isArray(pf.descriptor) ? pf.descriptor : null,
                        };
                        if (obj.descriptor) facesAll.push(obj);
                        map.set(pf.photo_id, {
                            photoId: obj.photoId,
                            photoUrl: obj.photoUrl,
                            photoTitle: obj.photoTitle,
                        });
                        return obj;
                    });
                return {
                    id: c.id,
                    label: c.label || 'Person',
                    thumbnail: c.thumbnail_url,
                    faces,
                    photos: Array.from(map.values()),
                    photoCount: map.size,
                };
            });

            setClusters(loaded);
            setIndexedFaces(facesAll);
            setSelectedCluster(null);
            setStatus({
                type: 'success',
                text: `Loaded ${loaded.length} saved person cluster(s).`,
            });
        } catch (err) {
            setStatus({ type: 'error', text: `Failed to load clusters: ${err.message}` });
        } finally {
            setLoadingDb(false);
        }
    };

    const pct = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

    return (
        <section className="album-face-lab">
            <div className="afl-header">
                <div>
                    <div className="afl-badge">
                        <ScanFace size={13} /> SELFIE FACE LAB
                    </div>
                    <h3>Classify Faces for Selfie Search</h3>
                    <p>
                        Detect every face in this album and group each person with all their pictures. Runs free in your browser.
                    </p>
                </div>

                <div className="afl-public-toggle">
                    <div className="afl-public-info">
                        {showFacesPublic ? <Eye size={16} color="#059669" /> : <EyeOff size={16} color="#64748b" />}
                        <div>
                            <strong>Show Faces on Public Page</strong>
                            <span>{showFacesPublic ? 'Visible to runners' : 'Hidden (private preview)'}</span>
                        </div>
                    </div>
                    <label className="afl-switch">
                        <input
                            type="checkbox"
                            checked={showFacesPublic}
                            disabled={togglingPublic}
                            onChange={(e) => handleToggleShowFacesPublic(e.target.checked)}
                        />
                        <span className="afl-slider-track" />
                    </label>
                </div>
            </div>

            {status && (
                <div className={`afl-status ${status.type}`}>
                    {status.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
                    <span>{status.text}</span>
                    <button type="button" onClick={() => setStatus(null)}><X size={15} /></button>
                </div>
            )}

            <div className="afl-controls">
                <div className="afl-slider">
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
                </div>

                <div className="afl-buttons">
                    <Button
                        onClick={handleClassify}
                        disabled={scanning || loadingModels || !photos?.length}
                        style={{ background: '#F5A623', borderColor: '#F5A623', color: '#fff', gap: '0.45rem' }}
                    >
                        {loadingModels ? (
                            <><Loader2 size={15} className="afl-spin" /> Loading Models...</>
                        ) : scanning ? (
                            <><Loader2 size={15} className="afl-spin" /> Scanning ({progress.current}/{progress.total})</>
                        ) : (
                            <><ScanFace size={15} /> Classify Faces</>
                        )}
                    </Button>
                    <Button variant="outline" onClick={handleLoad} disabled={scanning || loadingDb}>
                        {loadingDb ? <Loader2 size={15} className="afl-spin" /> : <Database size={15} />} Load Saved
                    </Button>
                    <Button variant="outline" onClick={handleSave} disabled={scanning || savingDb || clusters.length === 0}>
                        {savingDb ? <Loader2 size={15} className="afl-spin" /> : <Save size={15} />} Save to DB
                    </Button>
                </div>
            </div>

            {scanning && (
                <div className="afl-progress">
                    <div className="afl-progress-meta">
                        <span>Scanning photo <strong>{progress.current}</strong> of <strong>{progress.total}</strong></span>
                        <span>{pct}%</span>
                    </div>
                    <div className="afl-progress-track">
                        <div className="afl-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                </div>
            )}

            {clusters.length > 0 && (
                <div className="afl-clusters">
                    <h4><Users size={15} /> Detected People ({clusters.length})</h4>
                    <div className="afl-clusters-grid">
                        {clusters.map((c) => (
                            <button
                                key={c.id}
                                type="button"
                                className={`afl-cluster-card ${selectedCluster?.id === c.id ? 'active' : ''}`}
                                onClick={() => setSelectedCluster((prev) => (prev?.id === c.id ? null : c))}
                            >
                                <div className="afl-avatar">
                                    {c.thumbnail ? <img src={c.thumbnail} alt={c.label} /> : <Users size={20} />}
                                </div>
                                <span className="afl-label">{c.label}</span>
                                <span className="afl-count">{c.photoCount} photo{c.photoCount !== 1 ? 's' : ''}</span>
                            </button>
                        ))}
                    </div>

                    {selectedCluster && (
                        <div className="afl-photos-panel">
                            <div className="afl-photos-head">
                                <strong>{selectedCluster.label} — {selectedCluster.photoCount} picture{selectedCluster.photoCount !== 1 ? 's' : ''}</strong>
                                <button type="button" onClick={() => setSelectedCluster(null)}><X size={14} /> Close</button>
                            </div>
                            <div className="afl-photos-grid">
                                {selectedCluster.photos.map((p) => (
                                    <a key={p.photoId} href={p.photoUrl} target="_blank" rel="noreferrer" className="afl-photo-item">
                                        <img src={p.photoUrl} alt={p.photoTitle} loading="lazy" />
                                        <span>{p.photoTitle}</span>
                                    </a>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            <style>{`
                .album-face-lab {
                    background: #ffffff;
                    border: 1px solid #e2e8f0;
                    border-radius: 16px;
                    padding: 1.5rem;
                    margin: 2rem 0;
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
                }
                .afl-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 0.35rem;
                    background: #fffbeb;
                    color: #b45309;
                    border: 1px solid #fde68a;
                    border-radius: 999px;
                    padding: 2px 9px;
                    font-size: 0.7rem;
                    font-weight: 800;
                    margin-bottom: 0.5rem;
                }
                .afl-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1rem; }
                .afl-header h3 { margin: 0 0 0.25rem; font-size: 1.15rem; font-weight: 700; color: #0f172a; }
                .afl-header p { margin: 0; font-size: 0.88rem; color: #64748b; }
                .afl-public-toggle {
                    display: flex; align-items: center; gap: 0.9rem;
                    background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;
                    padding: 0.65rem 0.9rem;
                }
                .afl-public-info { display: flex; align-items: center; gap: 0.55rem; }
                .afl-public-info strong { display: block; font-size: 0.82rem; color: #0f172a; }
                .afl-public-info span { display: block; font-size: 0.72rem; color: #64748b; }
                .afl-switch { position: relative; display: inline-block; width: 44px; height: 24px; flex-shrink: 0; cursor: pointer; }
                .afl-switch input { opacity: 0; width: 0; height: 0; }
                .afl-slider-track { position: absolute; inset: 0; background: #cbd5e1; border-radius: 999px; transition: background 0.2s; }
                .afl-slider-track::before {
                    content: ''; position: absolute; width: 18px; height: 18px; left: 3px; bottom: 3px;
                    background: #fff; border-radius: 50%; transition: transform 0.2s;
                }
                .afl-switch input:checked + .afl-slider-track { background: #10b981; }
                .afl-switch input:checked + .afl-slider-track::before { transform: translateX(20px); }
                .afl-status {
                    display: flex; align-items: center; gap: 0.6rem;
                    padding: 0.75rem 1rem; border-radius: 10px; font-size: 0.86rem; font-weight: 600;
                    margin-bottom: 1rem;
                }
                .afl-status.success { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
                .afl-status.warning { background: #fffbeb; color: #92400e; border: 1px solid #fcd34d; }
                .afl-status.error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
                .afl-status button { margin-left: auto; background: none; border: none; color: inherit; cursor: pointer; display: flex; }
                .afl-controls { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 1rem; }
                .afl-slider { display: flex; flex-direction: column; gap: 0.35rem; min-width: 220px; }
                .afl-slider label { font-size: 0.82rem; font-weight: 600; color: #334155; }
                .afl-buttons { display: flex; flex-wrap: wrap; gap: 0.6rem; }
                .afl-buttons button { display: inline-flex; align-items: center; gap: 0.4rem; }
                .afl-progress { margin-top: 1rem; }
                .afl-progress-meta { display: flex; justify-content: space-between; font-size: 0.82rem; color: #475569; margin-bottom: 0.35rem; }
                .afl-progress-track { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
                .afl-progress-fill { height: 100%; background: #F5A623; transition: width 0.2s ease; }
                .afl-clusters { margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid #e2e8f0; }
                .afl-clusters h4 { display: flex; align-items: center; gap: 0.45rem; font-size: 0.92rem; margin: 0 0 0.8rem; color: #0f172a; }
                .afl-clusters-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(105px, 1fr)); gap: 0.75rem; }
                .afl-cluster-card {
                    border: 2px solid #e2e8f0; background: #f8fafc; border-radius: 12px;
                    padding: 0.65rem; display: flex; flex-direction: column; align-items: center; gap: 0.35rem; cursor: pointer;
                }
                .afl-cluster-card.active, .afl-cluster-card:hover { border-color: #F5A623; background: #fffbeb; }
                .afl-avatar { width: 56px; height: 56px; border-radius: 50%; overflow: hidden; background: #e2e8f0; display: flex; align-items: center; justify-content: center; color: #64748b; }
                .afl-avatar img { width: 100%; height: 100%; object-fit: cover; }
                .afl-label { font-size: 0.8rem; font-weight: 700; color: #0f172a; }
                .afl-count { font-size: 0.72rem; color: #64748b; }
                .afl-photos-panel { margin-top: 1rem; padding: 1rem; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; }
                .afl-photos-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; font-size: 0.88rem; }
                .afl-photos-head button { display: inline-flex; align-items: center; gap: 0.25rem; border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; padding: 0.25rem 0.6rem; cursor: pointer; font-size: 0.75rem; }
                .afl-photos-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 0.7rem; }
                .afl-photo-item { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; background: #fff; text-decoration: none; color: #475569; }
                .afl-photo-item img { width: 100%; aspect-ratio: 4/3; object-fit: cover; display: block; }
                .afl-photo-item span { display: block; padding: 0.35rem 0.5rem; font-size: 0.7rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .afl-spin { animation: aflSpin 0.9s linear infinite; }
                @keyframes aflSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
            `}</style>
        </section>
    );
};

export default AlbumFaceClassifier;
