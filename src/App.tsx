import { ChangeEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  ImagePlus,
  Link as LinkIcon,
  LogOut,
  Move,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Type,
  Upload,
  User,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  FIREBASE_PROJECT_ID,
  googleProvider,
} from './firebase';
import {
  AdminGameDraftPayload,
  CustomTemplateGame,
  NameSlotConfig,
  PhotoSlotConfig,
} from './types';
import {
  deleteAdminGame,
  fetchAdminGames,
  isAuthorizedAdminEmail,
  sanitizeImageUrl,
  saveAdminGame,
  uploadAdminImage,
} from './api';

const DEFAULT_PHOTO: PhotoSlotConfig = {
  xPct: 50,
  yPct: 38,
  widthPct: 34,
  heightPct: 34,
  shape: 'circle',
  borderWidth: 4,
  borderColor: '#FBBF24',
};

const DEFAULT_NAME: NameSlotConfig = {
  xPct: 50,
  yPct: 68,
  widthPct: 76,
  fontSizePct: 5.2,
  color: '#FFFFFF',
  align: 'center',
  fontWeight: 800,
  bgEnabled: false,
  bgColor: '#07080B',
};

function createBlankDraft(): AdminGameDraftPayload {
  return {
    title: '',
    hashtag: '#RoLL',
    coverImage: '',
    published: false,
    basePlays: 0,
    templatePlacement: {
      sampleImageUrl: '',
      photo: { ...DEFAULT_PHOTO },
      name: { ...DEFAULT_NAME },
    },
    resultImages: [],
  };
}

const COLOR_SWATCHES = ['#FFFFFF', '#FBBF24', '#07080B', '#EF4444', '#38BDF8', '#10B981'];

function parseReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

export default function App() {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [games, setGames] = useState<CustomTemplateGame[]>([]);
  const [loadingGames, setLoadingGames] = useState(false);
  const [editingGame, setEditingGame] = useState<CustomTemplateGame | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<AdminGameDraftPayload>(createBlankDraft);

  const [activeSlot, setActiveSlot] = useState<'photo' | 'name'>('photo');
  const [sampleName, setSampleName] = useState('Amith Madumal');
  const [sampleAvatar, setSampleAvatar] = useState<string | null>(null);
  const [activePreviewUrl, setActivePreviewUrl] = useState<string>('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadBatchStatus, setUploadBatchStatus] = useState<string | null>(null);
  const [pasteUrlsText, setPasteUrlsText] = useState('');
  const [showUrlPasteBox, setShowUrlPasteBox] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(480);
  const dragStateRef = useRef<{
    slot: 'photo' | 'name';
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
  } | null>(null);

  const isAuthorizedAdmin = Boolean(
    fbUser && fbUser.emailVerified && isAuthorizedAdminEmail(fbUser.email)
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setGames([]);
      return;
    }
    setLoadingGames(true);
    setStatusMessage(null);
    void fetchAdminGames()
      .then((list) => setGames(list))
      .catch((err) => {
        setStatusMessage({
          type: 'error',
          text: parseReadableError(err, 'Could not load admin games from Firestore.'),
        });
      })
      .finally(() => setLoadingGames(false));
  }, [isAuthorizedAdmin]);

  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el) return;
    const updateWidth = () => setCanvasWidth(el.clientWidth || 480);
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [editorOpen, activePreviewUrl, draft.resultImages.length]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = parseReadableError(err, 'Google Sign-In failed. Please try again.');
      if (msg.includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setAuthError(
          `Domain "${host}" is not authorized yet in Firebase Auth (${FIREBASE_PROJECT_ID}). Add "${host}" under Authentication -> Settings -> Authorized domains in Firebase Console, or run locally on localhost.`
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  const openNewGameEditor = () => {
    setEditingGame(null);
    setDraft(createBlankDraft());
    setActivePreviewUrl('');
    setPasteUrlsText('');
    setShowUrlPasteBox(false);
    setStatusMessage(null);
    setEditorOpen(true);
  };

  const openEditGameEditor = (game: CustomTemplateGame) => {
    setEditingGame(game);
    setDraft({
      title: game.title,
      hashtag: game.hashtag,
      coverImage: game.coverImage,
      published: game.published,
      basePlays: game.basePlays,
      templatePlacement: {
        sampleImageUrl: game.templatePlacement.sampleImageUrl ?? game.resultImages[0] ?? '',
        photo: { ...game.templatePlacement.photo },
        name: { ...game.templatePlacement.name },
      },
      resultImages: [...game.resultImages],
    });
    setActivePreviewUrl(game.templatePlacement.sampleImageUrl ?? game.resultImages[0] ?? '');
    setPasteUrlsText('');
    setShowUrlPasteBox(false);
    setStatusMessage(null);
    setEditorOpen(true);
  };

  const handleCoverUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAuthorizedAdmin) return;
    setUploadingCover(true);
    setStatusMessage(null);
    try {
      const url = await uploadAdminImage(file);
      setDraft((prev) => ({ ...prev, coverImage: url }));
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: parseReadableError(err, 'Cover upload failed.'),
      });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSampleAvatarSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSampleAvatar(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleBatchResultUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !isAuthorizedAdmin) return;

    setStatusMessage(null);
    const uploadedUrls: string[] = [];

    for (let i = 0; i < files.length; i += 1) {
      setUploadBatchStatus(`Uploading ${i + 1} / ${files.length}...`);
      try {
        const url = await uploadAdminImage(files[i]);
        uploadedUrls.push(url);
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: parseReadableError(err, `Failed uploading ${files[i].name}`),
        });
        break;
      }
    }

    setUploadBatchStatus(null);
    if (uploadedUrls.length > 0) {
      setDraft((prev) => {
        const nextResults = [...prev.resultImages, ...uploadedUrls].slice(0, 50);
        const firstPreview = prev.templatePlacement.sampleImageUrl || nextResults[0] || '';
        return {
          ...prev,
          templatePlacement: {
            ...prev.templatePlacement,
            sampleImageUrl: firstPreview,
          },
          resultImages: nextResults,
        };
      });
      if (!activePreviewUrl) {
        setActivePreviewUrl(uploadedUrls[0]);
      }
    }
  };

  const handleAddPastedUrls = () => {
    const lines = pasteUrlsText
      .split(/\r?\n/)
      .map((line) => sanitizeImageUrl(line))
      .filter((url): url is string => Boolean(url));

    if (lines.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Paste one or more valid https:// image URLs (one per line).',
      });
      return;
    }

    setDraft((prev) => {
      const nextResults = [...prev.resultImages, ...lines].slice(0, 50);
      const firstPreview = prev.templatePlacement.sampleImageUrl || nextResults[0] || '';
      return {
        ...prev,
        templatePlacement: {
          ...prev.templatePlacement,
          sampleImageUrl: firstPreview,
        },
        resultImages: nextResults,
      };
    });
    if (!activePreviewUrl) {
      setActivePreviewUrl(lines[0]);
    }
    setPasteUrlsText('');
    setShowUrlPasteBox(false);
    setStatusMessage({ type: 'success', text: `Added ${lines.length} result image URL(s).` });
  };

  const handleSlotPointerDown = (
    slot: 'photo' | 'name',
    e: PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveSlot(slot);
    e.currentTarget.setPointerCapture(e.pointerId);

    const origXPct =
      slot === 'photo'
        ? draft.templatePlacement.photo.xPct
        : draft.templatePlacement.name.xPct;
    const origYPct =
      slot === 'photo'
        ? draft.templatePlacement.photo.yPct
        : draft.templatePlacement.name.yPct;

    dragStateRef.current = {
      slot,
      startX: e.clientX,
      startY: e.clientY,
      origXPct,
      origYPct,
    };
  };

  const handleSlotPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const container = canvasBoxRef.current;
    if (!drag || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const deltaXPct = ((e.clientX - drag.startX) / rect.width) * 100;
    const deltaYPct = ((e.clientY - drag.startY) / rect.height) * 100;

    const nextX = Math.round(Math.min(95, Math.max(5, drag.origXPct + deltaXPct)) * 10) / 10;
    const nextY = Math.round(Math.min(95, Math.max(5, drag.origYPct + deltaYPct)) * 10) / 10;

    setDraft((prev) => {
      if (drag.slot === 'photo') {
        return {
          ...prev,
          templatePlacement: {
            ...prev.templatePlacement,
            photo: { ...prev.templatePlacement.photo, xPct: nextX, yPct: nextY },
          },
        };
      }
      return {
        ...prev,
        templatePlacement: {
          ...prev.templatePlacement,
          name: { ...prev.templatePlacement.name, xPct: nextX, yPct: nextY },
        },
      };
    });
  };

  const handleSlotPointerUp = () => {
    dragStateRef.current = null;
  };

  const handleSaveGame = async (publishNow: boolean) => {
    if (!isAuthorizedAdmin) return;
    setStatusMessage(null);

    if (!draft.title.trim()) {
      setStatusMessage({ type: 'error', text: 'Enter a game title first.' });
      return;
    }
    if (!sanitizeImageUrl(draft.coverImage)) {
      setStatusMessage({
        type: 'error',
        text: 'Upload a 16:9 cover thumbnail or paste a valid https:// image URL.',
      });
      return;
    }
    if (publishNow && draft.resultImages.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Add at least 1 random result image before publishing.',
      });
      return;
    }

    setSaving(true);
    try {
      const maxOrder = games.reduce((max, item) => Math.max(max, item.releaseOrder), 10);
      const payload: AdminGameDraftPayload = {
        ...draft,
        published: publishNow,
        templatePlacement: {
          ...draft.templatePlacement,
          sampleImageUrl:
            activePreviewUrl || draft.templatePlacement.sampleImageUrl || draft.resultImages[0] || '',
        },
      };
      const saved = await saveAdminGame(
        payload,
        editingGame ?? undefined,
        Math.min(1000000, maxOrder + 1)
      );
      setGames((prev) => {
        const exists = prev.some((g) => g.id === saved.id);
        return exists ? prev.map((g) => (g.id === saved.id ? saved : g)) : [saved, ...prev];
      });
      setEditingGame(saved);
      setDraft((prev) => ({ ...prev, published: saved.published }));
      setStatusMessage({
        type: 'success',
        text: publishNow
          ? 'Published live! Players inside Facebook Instant Games will see this game immediately.'
          : 'Saved as draft.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: parseReadableError(err, 'Save failed.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (game: CustomTemplateGame) => {
    if (!isAuthorizedAdmin) return;
    try {
      const updated = await saveAdminGame(
        {
          title: game.title,
          hashtag: game.hashtag,
          coverImage: game.coverImage,
          published: !game.published,
          basePlays: game.basePlays,
          templatePlacement: game.templatePlacement,
          resultImages: game.resultImages,
        },
        game
      );
      setGames((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: parseReadableError(err, 'Could not update publish status.'),
      });
    }
  };

  const handleDeleteGame = async (game: CustomTemplateGame) => {
    if (!isAuthorizedAdmin) return;
    try {
      await deleteAdminGame(game.id);
      setGames((prev) => prev.filter((g) => g.id !== game.id));
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: parseReadableError(err, 'Could not delete game.'),
      });
    }
  };

  const currentPreviewSrc =
    activePreviewUrl || draft.templatePlacement.sampleImageUrl || draft.resultImages[0] || '';
  const photoCfg = draft.templatePlacement.photo;
  const nameCfg = draft.templatePlacement.name;

  return (
    <div className="min-h-screen bg-[#07080B] text-slate-100">
      <header className="border-b border-amber-400/15 bg-[#050608]">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400 font-display text-sm font-extrabold text-slate-950">
              R
            </div>
            <div>
              <p className="font-display text-sm font-extrabold text-white">RoLL Admin Studio</p>
              <p className="text-[11px] text-amber-400/90">Connected to Firestore DB</p>
            </div>
          </div>

          {fbUser && (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        {!authReady ? (
          <div className="mx-auto max-w-md rounded-2xl border border-amber-400/25 bg-[#12151C] p-6 text-center text-sm text-slate-300">
            Checking Admin session...
          </div>
        ) : !fbUser ? (
          <div className="mx-auto max-w-md space-y-5 rounded-2xl border border-amber-400/30 bg-[#12151C] p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-extrabold text-white">
                  RoLL Admin Sign In
                </h1>
                <p className="text-xs text-slate-400">
                  Sign in with your verified owner Google account to publish games live to Facebook Instant Games.
                </p>
              </div>
            </div>

            {authError && (
              <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium leading-relaxed text-red-200">
                {authError}
              </p>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-extrabold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-60"
            >
              <span>{authBusy ? 'Connecting to Google...' : 'Sign in with Google'}</span>
            </button>
          </div>
        ) : !isAuthorizedAdmin ? (
          <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-red-500/40 bg-[#12151C] p-6 shadow-2xl">
            <h1 className="font-display text-lg font-extrabold text-white">
              Admin Access Restricted
            </h1>
            <p className="text-xs leading-relaxed text-slate-300">
              Signed in as <span className="font-semibold text-amber-300">{fbUser.email ?? 'Unknown account'}</span>. Only {BOOTSTRAPPED_ADMIN_EMAIL} can publish or manage games.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out &amp; Switch Account</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/25 bg-[#12151C] px-4 py-3.5 sm:px-6">
              <div className="flex items-center gap-3">
                {editorOpen && (
                  <button
                    type="button"
                    onClick={() => setEditorOpen(false)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#090B0F] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-300"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 text-amber-400" />
                    <span>All Admin Games</span>
                  </button>
                )}
                <div>
                  <h1 className="font-display text-base font-extrabold text-white sm:text-lg">
                    {editorOpen ? (editingGame ? 'Edit Custom Game' : 'Create New Game') : 'Published & Draft Games'}
                  </h1>
                  <p className="text-xs text-slate-400">
                    {fbUser.email} · Synced directly with your Facebook Instant Games frontend
                  </p>
                </div>
              </div>

              {!editorOpen && (
                <button
                  type="button"
                  onClick={openNewGameEditor}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Game</span>
                </button>
              )}
            </div>

            {statusMessage && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
                  statusMessage.type === 'error'
                    ? 'border-red-500/40 bg-red-500/10 text-red-200'
                    : 'border-amber-400/40 bg-amber-400/10 text-amber-200'
                }`}
              >
                {statusMessage.text}
              </div>
            )}

            {!editorOpen ? (
              <div className="space-y-4">
                {loadingGames ? (
                  <div className="rounded-2xl border border-white/10 bg-[#12151C] p-8 text-center text-sm text-slate-400">
                    Loading cloud games...
                  </div>
                ) : games.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-amber-400/35 bg-[#12151C] p-8 text-center">
                    <p className="font-display text-base font-bold text-white">No custom games yet</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Create your first game, add random result images, place the user photo &amp; name spot, and publish live.
                    </p>
                    <button
                      type="button"
                      onClick={openNewGameEditor}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Create First Game</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {games.map((game) => (
                      <div
                        key={game.id}
                        className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12151C]"
                      >
                        <div className="aspect-video w-full overflow-hidden bg-[#090B0F]">
                          <img
                            src={game.coverImage}
                            alt={game.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                          <div>
                            <p className="text-xs font-bold text-amber-400">
                              {game.published ? 'Published' : 'Draft'} · {game.resultImages.length} results ·{' '}
                              <span className="font-mono-tabular text-slate-400">{game.basePlays} plays</span>
                            </p>
                            <h2 className="mt-1 line-clamp-2 font-display text-sm font-extrabold text-white">
                              {game.title}
                            </h2>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                            <button
                              type="button"
                              onClick={() => openEditGameEditor(game)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-400/20"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleTogglePublish(game)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                            >
                              {game.published ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              <span>{game.published ? 'Unpublish' : 'Publish'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteGame(game)}
                              aria-label={`Delete ${game.title}`}
                              className="ml-auto inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {/* 1. Game Info & 16:9 Thumbnail */}
                <section className="space-y-4 rounded-2xl border border-white/10 bg-[#12151C] p-5">
                  <h2 className="font-display text-sm font-extrabold text-amber-400">
                    1. Game Details &amp; 16:9 Thumbnail
                  </h2>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.2fr_1fr]">
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="game-title" className="block text-xs font-semibold text-slate-300">
                          Game Title
                        </label>
                        <input
                          id="game-title"
                          type="text"
                          placeholder="e.g. What will your 2027 destiny look like?"
                          value={draft.title}
                          onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                          className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#090B0F] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="game-hashtag" className="block text-xs font-semibold text-slate-300">
                            Hashtag
                          </label>
                          <input
                            id="game-hashtag"
                            type="text"
                            placeholder="#RoLL2027"
                            value={draft.hashtag}
                            onChange={(e) => setDraft((prev) => ({ ...prev, hashtag: e.target.value }))}
                            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#090B0F] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="game-base-plays" className="block text-xs font-semibold text-slate-300">
                            Base Plays
                          </label>
                          <input
                            id="game-base-plays"
                            type="number"
                            min={0}
                            max={100000000}
                            value={draft.basePlays ?? 0}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                basePlays: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#090B0F] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-400/20">
                          <Upload className="h-4 w-4" />
                          <span>{uploadingCover ? 'Uploading...' : 'Upload 16:9 Cover'}</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleCoverUpload}
                            className="sr-only"
                          />
                        </label>

                        <div>
                          <label htmlFor="cover-url-input" className="block text-[11px] font-medium text-slate-400">
                            Or paste 16:9 Thumbnail HTTPS URL
                          </label>
                          <input
                            id="cover-url-input"
                            type="url"
                            placeholder="https://..."
                            value={draft.coverImage}
                            onChange={(e) => setDraft((prev) => ({ ...prev, coverImage: e.target.value }))}
                            className="mt-1 w-full rounded-xl border border-white/15 bg-[#090B0F] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-400">16:9 Home Preview</p>
                      <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/15 bg-[#090B0F]">
                        {draft.coverImage ? (
                          <img
                            src={draft.coverImage}
                            alt="Cover preview"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">
                            16:9 thumbnail preview
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* 2. Random Result Images */}
                <section className="space-y-4 rounded-2xl border border-white/10 bg-[#12151C] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-sm font-extrabold text-amber-400">
                        2. Random Result Images ({draft.resultImages.length}/50)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Upload or paste all similar-layout result variations here. One image is picked at random when a user plays.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowUrlPasteBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-[#090B0F] px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:border-amber-400/50 hover:text-amber-300"
                      >
                        <LinkIcon className="h-3.5 w-3.5 text-amber-400" />
                        <span>Paste URLs</span>
                      </button>

                      <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300">
                        <ImagePlus className="h-4 w-4" />
                        <span>{uploadBatchStatus ?? 'Upload Result Images'}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleBatchResultUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  {showUrlPasteBox && (
                    <div className="space-y-2 rounded-xl border border-amber-400/25 bg-[#090B0F] p-3.5">
                      <label htmlFor="batch-urls-textarea" className="block text-xs font-semibold text-slate-300">
                        Paste HTTPS Image URLs (one per line)
                      </label>
                      <textarea
                        id="batch-urls-textarea"
                        rows={4}
                        placeholder={'https://example.com/result-1.png\nhttps://example.com/result-2.png'}
                        value={pasteUrlsText}
                        onChange={(e) => setPasteUrlsText(e.target.value)}
                        className="w-full rounded-lg border border-white/15 bg-[#12151C] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowUrlPasteBox(false)}
                          className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/5"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleAddPastedUrls}
                          className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
                        >
                          Add Result URLs
                        </button>
                      </div>
                    </div>
                  )}

                  {draft.resultImages.length > 0 && (
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-6">
                      {draft.resultImages.map((imgUrl, idx) => {
                        const isSelected = currentPreviewSrc === imgUrl;
                        return (
                          <div
                            key={`${imgUrl}-${idx}`}
                            className={`group relative overflow-hidden rounded-xl border bg-[#090B0F] ${
                              isSelected ? 'border-2 border-amber-400' : 'border-white/10'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setActivePreviewUrl(imgUrl)}
                              className="block w-full text-left"
                              title="Preview placement on this image"
                            >
                              <img
                                src={imgUrl}
                                alt={`Result variation ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="aspect-square w-full object-cover"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDraft((prev) => ({
                                  ...prev,
                                  resultImages: prev.resultImages.filter((_, i) => i !== idx),
                                }));
                                if (activePreviewUrl === imgUrl) setActivePreviewUrl('');
                              }}
                              aria-label="Remove result image"
                              className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-black/80 text-red-300 opacity-90 hover:bg-red-600 hover:text-white"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 3. Main Placement Editor */}
                <section className="space-y-5 rounded-2xl border border-amber-400/30 bg-[#12151C] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-sm font-extrabold text-amber-400">
                        3. Main Placement Editor (Drag Photo &amp; Name to Position)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Drag the Profile Photo and User Name directly on the image below, then fine-tune size and style.
                      </p>
                    </div>

                    <div className="flex items-center gap-1 rounded-lg bg-[#090B0F] p-1">
                      <button
                        type="button"
                        onClick={() => setActiveSlot('photo')}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold ${
                          activeSlot === 'photo'
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <User className="h-3.5 w-3.5" />
                        <span>Photo Slot</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveSlot('name')}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold ${
                          activeSlot === 'name'
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Type className="h-3.5 w-3.5" />
                        <span>Name Slot</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.15fr_1fr]">
                    <div className="flex flex-col items-center justify-start rounded-xl border border-white/10 bg-[#090B0F] p-3">
                      {currentPreviewSrc ? (
                        <div
                          ref={canvasBoxRef}
                          className="relative w-full max-w-[540px] select-none overflow-hidden rounded-lg"
                        >
                          <img
                            src={currentPreviewSrc}
                            alt="Placement template preview"
                            referrerPolicy="no-referrer"
                            draggable={false}
                            className="block h-auto w-full"
                          />

                          <div
                            onPointerDown={(e) => handleSlotPointerDown('photo', e)}
                            onPointerMove={handleSlotPointerMove}
                            onPointerUp={handleSlotPointerUp}
                            onPointerCancel={handleSlotPointerUp}
                            style={{
                              left: `${photoCfg.xPct}%`,
                              top: `${photoCfg.yPct}%`,
                              width: `${photoCfg.widthPct}%`,
                              ...(photoCfg.shape === 'circle'
                                ? { aspectRatio: '1 / 1' }
                                : { height: `${photoCfg.heightPct}%` }),
                              transform: 'translate(-50%, -50%)',
                              borderRadius:
                                photoCfg.shape === 'circle'
                                  ? '9999px'
                                  : photoCfg.shape === 'rounded'
                                  ? '14%'
                                  : '0px',
                              borderWidth: `${Math.max(1, (photoCfg.borderWidth / 600) * canvasWidth)}px`,
                              borderStyle: 'solid',
                              borderColor: photoCfg.borderColor,
                            }}
                            className={`absolute z-10 flex cursor-grab items-center justify-center overflow-hidden bg-[#12151C]/90 active:cursor-grabbing ${
                              activeSlot === 'photo'
                                ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-black/40'
                                : 'ring-1 ring-white/40'
                            }`}
                          >
                            {sampleAvatar ? (
                              <img
                                src={sampleAvatar}
                                alt="Sample avatar"
                                draggable={false}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex flex-col items-center justify-center text-amber-400">
                                <User className="h-6 w-6" />
                                <span className="mt-0.5 text-[10px] font-bold">PHOTO</span>
                              </div>
                            )}
                          </div>

                          <div
                            onPointerDown={(e) => handleSlotPointerDown('name', e)}
                            onPointerMove={handleSlotPointerMove}
                            onPointerUp={handleSlotPointerUp}
                            onPointerCancel={handleSlotPointerUp}
                            style={{
                              left: `${nameCfg.xPct}%`,
                              top: `${nameCfg.yPct}%`,
                              width: `${nameCfg.widthPct}%`,
                              transform: 'translate(-50%, -50%)',
                              fontSize: `${Math.max(10, (nameCfg.fontSizePct / 100) * canvasWidth)}px`,
                              color: nameCfg.color,
                              fontWeight: nameCfg.fontWeight,
                              textAlign: nameCfg.align,
                              backgroundColor: nameCfg.bgEnabled ? `${nameCfg.bgColor}E0` : 'transparent',
                              textShadow: nameCfg.bgEnabled ? 'none' : '0 2px 8px rgba(0,0,0,0.75)',
                            }}
                            className={`absolute z-20 cursor-grab truncate rounded-lg px-2 py-1 font-display leading-tight active:cursor-grabbing ${
                              activeSlot === 'name'
                                ? 'outline-2 outline-dashed outline-amber-300'
                                : 'outline-1 outline-dashed outline-white/35'
                            }`}
                          >
                            {sampleName || 'Player Name'}
                          </div>
                        </div>
                      ) : (
                        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 text-center text-xs text-slate-500">
                          <Move className="h-6 w-6 text-amber-400/60" />
                          <p>Upload or paste at least 1 result image above to place the Photo &amp; Name slots.</p>
                        </div>
                      )}
                    </div>

                    <div className="space-y-4 rounded-xl border border-white/10 bg-[#090B0F] p-4">
                      {activeSlot === 'photo' ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="font-display text-xs font-extrabold uppercase tracking-wide text-amber-400">
                              Profile Photo Settings
                            </h3>
                            <span className="font-mono-tabular text-[11px] text-slate-400">
                              {photoCfg.xPct}% , {photoCfg.yPct}%
                            </span>
                          </div>

                          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-[#12151C] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50">
                            <Upload className="h-3.5 w-3.5 text-amber-400" />
                            <span>Test Sample Photo</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleSampleAvatarSelect}
                              className="sr-only"
                            />
                          </label>

                          <div>
                            <span className="block text-xs font-semibold text-slate-300">Shape</span>
                            <div className="mt-1.5 grid grid-cols-3 gap-2">
                              {(['circle', 'rounded', 'square'] as const).map((shape) => (
                                <button
                                  key={shape}
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      templatePlacement: {
                                        ...prev.templatePlacement,
                                        photo: { ...prev.templatePlacement.photo, shape },
                                      },
                                    }))
                                  }
                                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold capitalize ${
                                    photoCfg.shape === shape
                                      ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                                      : 'border-white/10 bg-[#12151C] text-slate-300 hover:border-white/25'
                                  }`}
                                >
                                  {shape}
                                </button>
                              ))}
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <span className="flex justify-between text-xs text-slate-300">
                              <span>Width Size</span>
                              <span className="font-mono-tabular text-amber-400">{photoCfg.widthPct}%</span>
                            </span>
                            <input
                              type="range"
                              min={10}
                              max={75}
                              step={0.5}
                              value={photoCfg.widthPct}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  templatePlacement: {
                                    ...prev.templatePlacement,
                                    photo: { ...prev.templatePlacement.photo, widthPct: Number(e.target.value) },
                                  },
                                }))
                              }
                              className="w-full accent-amber-400"
                            />
                          </label>

                          {photoCfg.shape !== 'circle' && (
                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Height Size</span>
                                <span className="font-mono-tabular text-amber-400">{photoCfg.heightPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={10}
                                max={75}
                                step={0.5}
                                value={photoCfg.heightPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      photo: { ...prev.templatePlacement.photo, heightPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>
                          )}

                          <div className="grid grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Left / Right (X)</span>
                                <span className="font-mono-tabular text-amber-400">{photoCfg.xPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={0.5}
                                value={photoCfg.xPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      photo: { ...prev.templatePlacement.photo, xPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Up / Down (Y)</span>
                                <span className="font-mono-tabular text-amber-400">{photoCfg.yPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={0.5}
                                value={photoCfg.yPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      photo: { ...prev.templatePlacement.photo, yPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Border Thickness</span>
                                <span className="font-mono-tabular text-amber-400">{photoCfg.borderWidth}px</span>
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={10}
                                step={1}
                                value={photoCfg.borderWidth}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      photo: { ...prev.templatePlacement.photo, borderWidth: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>

                            <div>
                              <span className="block text-xs text-slate-300">Border Color</span>
                              <div className="mt-1.5 flex items-center gap-1.5">
                                {COLOR_SWATCHES.map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        templatePlacement: {
                                          ...prev.templatePlacement,
                                          photo: { ...prev.templatePlacement.photo, borderColor: hex },
                                        },
                                      }))
                                    }
                                    aria-label={`Border color ${hex}`}
                                    style={{ backgroundColor: hex }}
                                    className={`h-6 w-6 rounded-full border ${
                                      photoCfg.borderColor.toUpperCase() === hex
                                        ? 'scale-110 border-amber-300 ring-2 ring-amber-400/50'
                                        : 'border-white/25'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="font-display text-xs font-extrabold uppercase tracking-wide text-amber-400">
                              User Name Settings
                            </h3>
                            <span className="font-mono-tabular text-[11px] text-slate-400">
                              {nameCfg.xPct}% , {nameCfg.yPct}%
                            </span>
                          </div>

                          <div>
                            <label htmlFor="sample-name-preview" className="block text-xs text-slate-300">
                              Test Name in Preview
                            </label>
                            <input
                              id="sample-name-preview"
                              type="text"
                              value={sampleName}
                              onChange={(e) => setSampleName(e.target.value)}
                              className="mt-1 w-full rounded-lg border border-white/15 bg-[#12151C] px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Font Size</span>
                                <span className="font-mono-tabular text-amber-400">{nameCfg.fontSizePct}%</span>
                              </span>
                              <input
                                type="range"
                                min={2}
                                max={12}
                                step={0.2}
                                value={nameCfg.fontSizePct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      name: { ...prev.templatePlacement.name, fontSizePct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Box Width</span>
                                <span className="font-mono-tabular text-amber-400">{nameCfg.widthPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={15}
                                max={95}
                                step={1}
                                value={nameCfg.widthPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      name: { ...prev.templatePlacement.name, widthPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Left / Right (X)</span>
                                <span className="font-mono-tabular text-amber-400">{nameCfg.xPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={0.5}
                                value={nameCfg.xPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      name: { ...prev.templatePlacement.name, xPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="flex justify-between text-xs text-slate-300">
                                <span>Up / Down (Y)</span>
                                <span className="font-mono-tabular text-amber-400">{nameCfg.yPct}%</span>
                              </span>
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={0.5}
                                value={nameCfg.yPct}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    templatePlacement: {
                                      ...prev.templatePlacement,
                                      name: { ...prev.templatePlacement.name, yPct: Number(e.target.value) },
                                    },
                                  }))
                                }
                                className="w-full accent-amber-400"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <span className="block text-xs text-slate-300">Text Align</span>
                              <div className="mt-1.5 grid grid-cols-3 gap-1">
                                {(['left', 'center', 'right'] as const).map((align) => (
                                  <button
                                    key={align}
                                    type="button"
                                    onClick={() =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        templatePlacement: {
                                          ...prev.templatePlacement,
                                          name: { ...prev.templatePlacement.name, align },
                                        },
                                      }))
                                    }
                                    className={`rounded-md border py-1.5 text-[11px] font-semibold capitalize ${
                                      nameCfg.align === align
                                        ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                                        : 'border-white/10 bg-[#12151C] text-slate-300'
                                    }`}
                                  >
                                    {align}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div>
                              <span className="block text-xs text-slate-300">Text Color</span>
                              <div className="mt-1.5 flex items-center gap-1.5">
                                {COLOR_SWATCHES.map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() =>
                                      setDraft((prev) => ({
                                        ...prev,
                                        templatePlacement: {
                                          ...prev.templatePlacement,
                                          name: { ...prev.templatePlacement.name, color: hex },
                                        },
                                      }))
                                    }
                                    aria-label={`Text color ${hex}`}
                                    style={{ backgroundColor: hex }}
                                    className={`h-6 w-6 rounded-full border ${
                                      nameCfg.color.toUpperCase() === hex
                                        ? 'scale-110 border-amber-300 ring-2 ring-amber-400/50'
                                        : 'border-white/25'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>

                          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-[#12151C] px-3 py-2">
                            <span className="text-xs font-semibold text-slate-200">
                              Name Background Strip
                            </span>
                            <input
                              type="checkbox"
                              checked={nameCfg.bgEnabled}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  templatePlacement: {
                                    ...prev.templatePlacement,
                                    name: { ...prev.templatePlacement.name, bgEnabled: e.target.checked },
                                  },
                                }))
                              }
                              className="h-4 w-4 accent-amber-400"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                <div className="flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveGame(false)}
                    className="whitespace-nowrap rounded-xl border border-white/15 bg-[#12151C] px-5 py-3 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveGame(true)}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-amber-400 px-6 py-3 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    <span>{saving ? 'Publishing...' : 'Publish Game'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
