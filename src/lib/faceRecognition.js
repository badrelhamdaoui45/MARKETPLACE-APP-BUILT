import * as faceapi from '@vladmandic/face-api';

const MODEL_URL = '/models';
let modelsLoadedPromise = null;

/**
 * Loads SSD MobileNetV1, 68-point Landmarks, and Face Recognition models once from /models.
 */
export async function loadFaceModels() {
    if (!modelsLoadedPromise) {
        modelsLoadedPromise = Promise.all([
            faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]).catch((err) => {
            modelsLoadedPromise = null;
            throw err;
        });
    }
    return modelsLoadedPromise;
}

/**
 * Loads a remote image URL with CORS enabled so pixel data can be read on canvas.
 */
export function loadImageFromUrl(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Could not load image (check CORS): ${url}`));
        // Cache-bust lightly only if needed; avoid breaking signed URLs
        img.src = url;
    });
}

/**
 * Loads a local File / Blob into an HTMLImageElement.
 */
export function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            resolve({ img, objectUrl });
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Could not read the selected image file.'));
        };
        img.src = objectUrl;
    });
}

/**
 * Creates a small square face crop data URL for displaying cluster avatars.
 */
export function cropFaceThumbnail(img, box, size = 128) {
    try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        // Add comfortable padding around the detected face box
        const pad = Math.max(box.width, box.height) * 0.25;
        const sx = Math.max(0, box.x - pad);
        const sy = Math.max(0, box.y - pad);
        const sw = Math.min(img.naturalWidth - sx, box.width + pad * 2);
        const sh = Math.min(img.naturalHeight - sy, box.height + pad * 2);

        if (sw <= 0 || sh <= 0) return null;

        // Center-crop to square
        const side = Math.min(sw, sh);
        const cx = sx + (sw - side) / 2;
        const cy = sy + (sh - side) / 2;

        ctx.drawImage(img, cx, cy, side, side, 0, 0, size, size);
        return canvas.toDataURL('image/jpeg', 0.85);
    } catch {
        return null;
    }
}

/**
 * Computes Euclidean distance between two 128-d face descriptor arrays.
 */
export function euclideanDistance(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
        const d = a[i] - b[i];
        sum += d * d;
    }
    return Math.sqrt(sum);
}

/**
 * Converts a face-api Euclidean distance into a human-friendly 0–100% similarity score.
 */
export function distanceToSimilarity(distance) {
    // 0.0 -> 100%, 0.50 -> ~50% match boundary, 1.0+ -> 0%
    const score = Math.max(0, Math.min(1, 1 - distance));
    return Math.round(score * 100);
}

/**
 * Detects all faces in an HTMLImageElement and returns descriptors, boxes, and thumbnails.
 */
export async function detectFacesInImage(img, minConfidence = 0.45) {
    await loadFaceModels();

    const options = new faceapi.SsdMobilenetv1Options({ minConfidence });
    const detections = await faceapi
        .detectAllFaces(img, options)
        .withFaceLandmarks()
        .withFaceDescriptors();

    return detections.map((det) => {
        const { x, y, width, height } = det.detection.box;
        const thumbnail = cropFaceThumbnail(img, det.detection.box, 128);
        return {
            descriptor: Array.from(det.descriptor),
            score: det.detection.score,
            box: {
                x: Math.round(x),
                y: Math.round(y),
                width: Math.round(width),
                height: Math.round(height),
            },
            // Normalized [ymin, xmin, ymax, xmax] in 0..1000 scale to match existing schema
            bounding_box: [
                Math.round((y / img.naturalHeight) * 1000),
                Math.round((x / img.naturalWidth) * 1000),
                Math.round(((y + height) / img.naturalHeight) * 1000),
                Math.round(((x + width) / img.naturalWidth) * 1000),
            ],
            thumbnail,
        };
    });
}

/**
 * Detects the primary (largest/most confident) face in a runner's selfie image.
 */
export async function detectSelfieFace(img) {
    const faces = await detectFacesInImage(img, 0.35);
    if (!faces.length) return null;

    // Pick the largest face in the selfie
    faces.sort((a, b) => (b.box.width * b.box.height) - (a.box.width * a.box.height));
    return faces[0];
}

/**
 * Computes the average (centroid) descriptor for a list of 128-d descriptors.
 */
function averageDescriptor(descriptors) {
    const len = descriptors[0].length;
    const avg = new Array(len).fill(0);
    for (const desc of descriptors) {
        for (let i = 0; i < len; i++) avg[i] += desc[i];
    }
    for (let i = 0; i < len; i++) avg[i] /= descriptors.length;
    return avg;
}

/**
 * Groups detected faces across all album photos into unique person clusters.
 * Each face item: { photoId, photoUrl, photoTitle, descriptor, box, bounding_box, thumbnail, score }
 */
export function clusterDetectedFaces(faces, threshold = 0.52) {
    const clusters = [];

    for (const face of faces) {
        let bestCluster = null;
        let bestDistance = Infinity;

        for (const cluster of clusters) {
            const dist = euclideanDistance(face.descriptor, cluster.centroid);
            if (dist < bestDistance) {
                bestDistance = dist;
                bestCluster = cluster;
            }
        }

        if (bestCluster && bestDistance <= threshold) {
            bestCluster.faces.push(face);
            bestCluster.photoMap.set(face.photoId, {
                photoId: face.photoId,
                photoUrl: face.photoUrl,
                photoTitle: face.photoTitle,
                bounding_box: face.bounding_box,
                thumbnail: face.thumbnail,
                distance: bestDistance,
            });
            bestCluster.centroid = averageDescriptor(bestCluster.faces.map((f) => f.descriptor));
            // Keep the highest-confidence face crop as avatar
            if (!bestCluster.thumbnail || face.score > bestCluster.bestScore) {
                bestCluster.thumbnail = face.thumbnail;
                bestCluster.bestScore = face.score;
            }
        } else {
            const photoMap = new Map();
            photoMap.set(face.photoId, {
                photoId: face.photoId,
                photoUrl: face.photoUrl,
                photoTitle: face.photoTitle,
                bounding_box: face.bounding_box,
                thumbnail: face.thumbnail,
                distance: 0,
            });
            clusters.push({
                id: `person-${clusters.length + 1}`,
                label: `Person #${clusters.length + 1}`,
                centroid: [...face.descriptor],
                thumbnail: face.thumbnail,
                bestScore: face.score,
                faces: [face],
                photoMap,
            });
        }
    }

    return clusters
        .map((c, idx) => ({
            id: c.id,
            label: `Person #${idx + 1}`,
            centroid: c.centroid,
            thumbnail: c.thumbnail,
            faces: c.faces,
            photos: Array.from(c.photoMap.values()),
            photoCount: c.photoMap.size,
        }))
        .sort((a, b) => b.photoCount - a.photoCount)
        .map((c, idx) => ({ ...c, label: `Person #${idx + 1}` }));
}

/**
 * Matches a selfie descriptor against all indexed faces and returns unique matching photos sorted by similarity.
 */
export function matchSelfieAgainstFaces(selfieDescriptor, faces, threshold = 0.55) {
    const byPhoto = new Map();

    for (const face of faces) {
        const distance = euclideanDistance(selfieDescriptor, face.descriptor);
        if (distance <= threshold) {
            const existing = byPhoto.get(face.photoId);
            if (!existing || distance < existing.distance) {
                byPhoto.set(face.photoId, {
                    photoId: face.photoId,
                    photoUrl: face.photoUrl,
                    photoTitle: face.photoTitle,
                    thumbnail: face.thumbnail,
                    distance,
                    similarity: distanceToSimilarity(distance),
                });
            }
        }
    }

    return Array.from(byPhoto.values()).sort((a, b) => a.distance - b.distance);
}
