import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from './firebase';
import {
  AdminGameDraftPayload,
  CustomTemplateGame,
  TemplatePlacementConfig,
} from './types';

function clamp(num: unknown, min: number, max: number, fallback: number): number {
  const n = typeof num === 'number' && Number.isFinite(num) ? num : Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

export function sanitizeImageUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 1000) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('./assets/')) {
    return trimmed;
  }
  return '';
}

function slugify(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || `game-${Date.now()}`;
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val) {
    return val;
  }
  return new Date().toISOString();
}

function docToCustomGame(id: string, raw: Record<string, unknown>): CustomTemplateGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = typeof raw.title === 'string' ? raw.title : '';
  const coverImage = sanitizeImageUrl(raw.coverImage);
  if (!title || !coverImage) return null;

  const placementRaw =
    raw.templatePlacement && typeof raw.templatePlacement === 'object'
      ? (raw.templatePlacement as Record<string, unknown>)
      : {};
  const photoRaw =
    placementRaw.photo && typeof placementRaw.photo === 'object'
      ? (placementRaw.photo as Record<string, unknown>)
      : {};
  const nameRaw =
    placementRaw.name && typeof placementRaw.name === 'object'
      ? (placementRaw.name as Record<string, unknown>)
      : {};

  const shapeVal =
    photoRaw.shape === 'circle' || photoRaw.shape === 'rounded' || photoRaw.shape === 'square'
      ? photoRaw.shape
      : 'circle';
  const alignVal =
    nameRaw.align === 'left' || nameRaw.align === 'center' || nameRaw.align === 'right'
      ? nameRaw.align
      : 'center';
  const weightVal =
    nameRaw.fontWeight === 600 || nameRaw.fontWeight === 700 || nameRaw.fontWeight === 800
      ? nameRaw.fontWeight
      : 800;

  const resultImages = Array.isArray(raw.resultImages)
    ? raw.resultImages
        .map((item) => sanitizeImageUrl(item))
        .filter((item): item is string => Boolean(item))
    : [];

  return {
    id,
    slug: typeof raw.slug === 'string' && raw.slug ? raw.slug : slugify(title),
    title,
    hashtag: typeof raw.hashtag === 'string' && raw.hashtag ? raw.hashtag : '#RoLL',
    coverImage,
    published: Boolean(raw.published),
    basePlays: clamp(raw.basePlays, 0, 100000000, 0),
    releaseOrder: clamp(raw.releaseOrder, 0, 1000000, 1),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
    templatePlacement: {
      sampleImageUrl: sanitizeImageUrl(placementRaw.sampleImageUrl) || undefined,
      photo: {
        xPct: clamp(photoRaw.xPct, 0, 100, 50),
        yPct: clamp(photoRaw.yPct, 0, 100, 38),
        widthPct: clamp(photoRaw.widthPct, 5, 90, 34),
        heightPct: clamp(photoRaw.heightPct, 5, 90, 34),
        shape: shapeVal,
        borderWidth: clamp(photoRaw.borderWidth, 0, 20, 4),
        borderColor: sanitizeHexColor(photoRaw.borderColor, '#FBBF24'),
      },
      name: {
        xPct: clamp(nameRaw.xPct, 0, 100, 50),
        yPct: clamp(nameRaw.yPct, 0, 100, 68),
        widthPct: clamp(nameRaw.widthPct, 10, 100, 76),
        fontSizePct: clamp(nameRaw.fontSizePct, 1, 20, 5.2),
        color: sanitizeHexColor(nameRaw.color, '#FFFFFF'),
        align: alignVal,
        fontWeight: weightVal,
        bgEnabled: Boolean(nameRaw.bgEnabled),
        bgColor: sanitizeHexColor(nameRaw.bgColor, '#07080B'),
      },
    },
    resultImages,
  };
}

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase());
}

export async function fetchAdminGames(): Promise<CustomTemplateGame[]> {
  try {
    const snap = await getDocs(collection(db, 'games'));
    const items: CustomTemplateGame[] = [];
    snap.forEach((docSnap) => {
      const parsed = docToCustomGame(docSnap.id, docSnap.data() as Record<string, unknown>);
      if (parsed) items.push(parsed);
    });
    return items.sort((a, b) => b.releaseOrder - a.releaseOrder);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'games');
  }
}

async function compressImageForUpload(file: File): Promise<{ blob: Blob; ext: string; contentType: string }> {
  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = imageUrl;
    });

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1280, img.naturalHeight || 720));
    const width = Math.max(1, Math.round((img.naturalWidth || 1280) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 720) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, ext: 'png', contentType: file.type || 'image/png' };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.86)
    );
    if (webpBlob && webpBlob.size > 0) {
      return { blob: webpBlob, ext: 'webp', contentType: 'image/webp' };
    }

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (pngBlob && pngBlob.size > 0) {
      return { blob: pngBlob, ext: 'png', contentType: 'image/png' };
    }

    return { blob: file, ext: 'png', contentType: file.type || 'image/png' };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function uploadAdminImage(file: File): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with your Admin Google account first.');
  }

  const { blob, ext, contentType } = await compressImageForUpload(file);
  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const storageRef = ref(storage, `roll-assets/${user.uid}/${id}.${ext}`);

  try {
    await uploadBytes(storageRef, blob, { contentType });
    return await getDownloadURL(storageRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Storage upload unavailable (${msg}). Use "Paste URLs" with direct https:// image links, or enable Firebase Storage.`
    );
  }
}

export async function saveAdminGame(
  payload: AdminGameDraftPayload,
  existingGame?: CustomTemplateGame,
  nextReleaseOrder = 100
): Promise<CustomTemplateGame> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with your Admin Google account first.');
  }

  const title = payload.title.trim().slice(0, 140);
  if (!title) {
    throw new Error('Game title is required.');
  }

  const rawHashtag = payload.hashtag.trim().slice(0, 50);
  const hashtag = rawHashtag ? (rawHashtag.startsWith('#') ? rawHashtag : `#${rawHashtag}`) : '#RoLL';

  const coverImage = sanitizeImageUrl(payload.coverImage);
  if (!coverImage) {
    throw new Error('A valid HTTPS 16:9 cover thumbnail URL is required.');
  }

  const resultImages = payload.resultImages
    .map((url) => sanitizeImageUrl(url))
    .filter((url): url is string => Boolean(url))
    .slice(0, 50);

  if (payload.published && resultImages.length === 0) {
    throw new Error('Add at least 1 result image before publishing.');
  }

  const sampleUrl = sanitizeImageUrl(payload.templatePlacement.sampleImageUrl) || resultImages[0] || '';
  const slug = existingGame?.slug ?? slugify(title);
  const randomSuffix = Math.random().toString(16).slice(2, 8);
  const gameId = existingGame?.id ?? `custom-${slug}-${randomSuffix}`;
  const releaseOrder = clamp(existingGame?.releaseOrder ?? nextReleaseOrder, 0, 1000000, 100);
  const basePlays = clamp(payload.basePlays ?? existingGame?.basePlays ?? 0, 0, 100000000, 0);

  const normalizedPlacement: TemplatePlacementConfig = {
    sampleImageUrl: sampleUrl,
    photo: {
      xPct: clamp(payload.templatePlacement.photo.xPct, 0, 100, 50),
      yPct: clamp(payload.templatePlacement.photo.yPct, 0, 100, 38),
      widthPct: clamp(payload.templatePlacement.photo.widthPct, 5, 90, 34),
      heightPct: clamp(payload.templatePlacement.photo.heightPct, 5, 90, 34),
      shape: payload.templatePlacement.photo.shape,
      borderWidth: clamp(payload.templatePlacement.photo.borderWidth, 0, 20, 4),
      borderColor: sanitizeHexColor(payload.templatePlacement.photo.borderColor, '#FBBF24'),
    },
    name: {
      xPct: clamp(payload.templatePlacement.name.xPct, 0, 100, 50),
      yPct: clamp(payload.templatePlacement.name.yPct, 0, 100, 68),
      widthPct: clamp(payload.templatePlacement.name.widthPct, 10, 100, 76),
      fontSizePct: clamp(payload.templatePlacement.name.fontSizePct, 1, 20, 5.2),
      color: sanitizeHexColor(payload.templatePlacement.name.color, '#FFFFFF'),
      align: payload.templatePlacement.name.align,
      fontWeight: payload.templatePlacement.name.fontWeight,
      bgEnabled: Boolean(payload.templatePlacement.name.bgEnabled),
      bgColor: sanitizeHexColor(payload.templatePlacement.name.bgColor, '#07080B'),
    },
  };

  const gamePath = `games/${gameId}`;

  if (existingGame) {
    try {
      await updateDoc(doc(db, 'games', gameId), {
        slug,
        title,
        hashtag,
        coverImage,
        published: Boolean(payload.published),
        basePlays,
        releaseOrder,
        updatedAt: serverTimestamp(),
        templatePlacement: normalizedPlacement,
        resultImages,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, gamePath);
    }
  } else {
    try {
      await setDoc(doc(db, 'games', gameId), {
        id: gameId,
        slug,
        title,
        hashtag,
        coverImage,
        published: Boolean(payload.published),
        basePlays,
        releaseOrder,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        templatePlacement: normalizedPlacement,
        resultImages,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, gamePath);
    }
  }

  const nowIso = new Date().toISOString();
  return {
    id: gameId,
    slug,
    title,
    hashtag,
    coverImage,
    published: Boolean(payload.published),
    basePlays,
    releaseOrder,
    createdAt: existingGame?.createdAt ?? nowIso,
    updatedAt: nowIso,
    templatePlacement: {
      ...normalizedPlacement,
      sampleImageUrl: normalizedPlacement.sampleImageUrl || undefined,
    },
    resultImages,
  };
}

export async function deleteAdminGame(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'games', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `games/${id}`);
  }
}
