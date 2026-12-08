import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  X,
  Save,
  RefreshCw,
  KeyRound,
  Copy,
  Check,
  Edit3,
  Camera,
  User,
  SlidersHorizontal,
  Eye,
  Lock,
} from 'lucide-react';
import { StatusLabel } from './StatusLabel.tsx';
import { TokensBadge } from './TokensBadge.tsx';
import { US_STATES, getCitiesByState } from '../data/usLocations.ts';
import { apiFetch } from '../lib/apiClient.ts';
import { getVariedStarterTokenBalance } from '../lib/csvUtils.ts';
import { DISPLAY_COLORS } from '../lib/displayStyles.ts';
import {
  getAdvertiserInitials,
  isSafeProfilePhotoUrl,
  processProfilePhotoFile,
} from '../lib/imageUtils.ts';
import type {
  AccountStatus,
  Advertisement,
  AdvertisementLocation,
  AdvertiserAccount,
  AuditLog,
  AvailabilityStatus,
  EnvironmentMode,
  IntegrationCredential,
  VerificationRecord,
  VerificationStatus,
} from '../types/megamanager.ts';

export type AccountDrawerMode = 'overview' | 'edit_profile' | 'edit_account';

interface AccountDetailDrawerProps {
  account: AdvertiserAccount | null;
  initialMode?: AccountDrawerMode;
  canManageAccounts?: boolean;
  advertisements: Advertisement[];
  locations: AdvertisementLocation[];
  auditLogs: AuditLog[];
  verifications?: VerificationRecord[];
  ephemeralPlaintextToken?: string;
  onProfileTokenGenerated?: (accountId: string, plaintextToken: string, tokenPrefix: string) => void;
  onSaveProfileTokenCredential?: (
    payload: Omit<IntegrationCredential, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onEditAd?: (ad: Advertisement) => void;
  onClose: () => void;
  onSaveUpdates: (id: string, updates: Partial<AdvertiserAccount>) => Promise<void>;
  onNotify?: (title: string, description: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

function formatFirestoreTime(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'string') return new Date(ts).toLocaleString();
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString();
  }
  return 'Recorded';
}

export function AccountDetailDrawer({
  account,
  initialMode = 'overview',
  canManageAccounts = false,
  advertisements,
  locations,
  auditLogs,
  verifications = [],
  ephemeralPlaintextToken,
  onProfileTokenGenerated,
  onSaveProfileTokenCredential,
  onEditAd,
  onClose,
  onSaveUpdates,
  onNotify,
}: AccountDetailDrawerProps) {
  const [mode, setMode] = useState<AccountDrawerMode>(canManageAccounts ? initialMode : 'overview');

  // Profile fields
  const [advertiserName, setAdvertiserName] = useState(account?.advertiserName || '');
  const [email, setEmail] = useState(account?.email || '');
  const [mobileNumber, setMobileNumber] = useState<string>(account?.mobileNumber || '');
  const [ageInput, setAgeInput] = useState<string>(
    typeof account?.age === 'number' ? String(account.age) : ''
  );
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string>(
    account?.profilePhotoUrl || ''
  );
  const [primaryState, setPrimaryState] = useState(account?.primaryState || 'NY');
  const [primaryCity, setPrimaryCity] = useState(account?.primaryCity || 'New York City');
  const [targetZip, setTargetZip] = useState(account?.targetZip || '10001');
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Account fields
  const [accountCode, setAccountCode] = useState(account?.accountCode || '');
  const [businessIdentifier, setBusinessIdentifier] = useState(account?.businessIdentifier || '');
  const [status, setStatus] = useState<AccountStatus>(account?.status || 'PENDING_VERIFICATION');
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>(
    account?.verificationStatus || 'PENDING_CONFIRMATION'
  );
  const [availabilityStatus, setAvailabilityStatus] = useState<AvailabilityStatus>(
    account?.availabilityStatus || 'AVAILABLE'
  );
  const [environment, setEnvironment] = useState<EnvironmentMode>(
    account?.environment || 'production'
  );
  const [tokenBalance, setTokenBalance] = useState<number>(
    account ? (account.tokenBalance ?? getVariedStarterTokenBalance(account.accountCode)) : getVariedStarterTokenBalance(0)
  );
  const [notes, setNotes] = useState(account?.notes || '');
  const [saving, setSaving] = useState(false);
  const [generatingToken, setGeneratingToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  const stateCities = useMemo(() => getCitiesByState(primaryState), [primaryState]);

  if (!account) return null;

  const assignedAds = advertisements.filter((ad) => ad.accountId === account.id);
  const targetLocs = locations.filter((loc) => loc.accountId === account.id);
  const accountVerifications = verifications.filter((v) => v.accountId === account.id);
  const matchedPhone = accountVerifications.find((v) => v.phoneMasked)?.phoneMasked;
  const accountLogs = auditLogs.filter(
    (log) => log.resourceId === account.id || log.summary.includes(account.accountCode)
  );

  const resetEditsToAccount = () => {
    setAdvertiserName(account.advertiserName);
    setEmail(account.email);
    setMobileNumber(account.mobileNumber || '');
    setAgeInput(typeof account.age === 'number' ? String(account.age) : '');
    setProfilePhotoUrl(account.profilePhotoUrl || '');
    setPrimaryState(account.primaryState);
    setPrimaryCity(account.primaryCity);
    setTargetZip(account.targetZip);
    setAccountCode(account.accountCode);
    setBusinessIdentifier(account.businessIdentifier);
    setStatus(account.status);
    setVerificationStatus(account.verificationStatus);
    setAvailabilityStatus(account.availabilityStatus);
    setEnvironment(account.environment);
    setTokenBalance(account.tokenBalance ?? getVariedStarterTokenBalance(account.accountCode));
    setNotes(account.notes || '');
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  const handleStateChange = (newState: string) => {
    setPrimaryState(newState);
    const cities = getCitiesByState(newState);
    if (cities.length > 0) {
      setPrimaryCity(cities[0].name);
      if (cities[0].zipCodes[0]) {
        setTargetZip(cities[0].zipCodes[0]);
      }
    }
  };

  const handleSave = async () => {
    if (!canManageAccounts) {
      onNotify?.('Permission Required', 'Only an Admin or the App Owner can edit saved accounts.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const cleanCode = accountCode.trim();
      if (!/^[a-zA-Z0-9_-]{3,40}$/.test(cleanCode)) {
        throw new Error('Unique Account ID must be 3-40 alphanumeric, hyphen, or underscore characters.');
      }
      const cleanName = advertiserName.trim();
      if (cleanName.length < 2) {
        throw new Error('Advertiser Name must be at least 2 characters.');
      }
      const cleanBiz = businessIdentifier.trim();
      if (cleanBiz.length < 2) {
        throw new Error('Business Identifier must be at least 2 characters.');
      }
      const cleanEmail = email.trim();
      if (cleanEmail.length < 5 || !cleanEmail.includes('@')) {
        throw new Error('A valid Associated Email (at least 5 characters) is required.');
      }
      const cleanCity = primaryCity.trim();
      if (cleanCity.length < 2) {
        throw new Error('City must be at least 2 characters.');
      }
      const cleanZip = targetZip.trim();
      if (cleanZip.length < 5) {
        throw new Error('ZIP Code must be at least 5 characters.');
      }

      const parsed = Number(tokenBalance);
      const clampedBalance = Number.isFinite(parsed)
        ? Math.max(0, Math.min(1000000, Math.round(parsed)))
        : 0;
      const trimmedAge = ageInput.trim();
      let ageUpdate: number | null | undefined;
      if (trimmedAge === '') {
        ageUpdate = account.age !== undefined ? null : undefined;
      } else {
        const roundedAge = Math.round(Number(trimmedAge));
        if (!Number.isFinite(roundedAge) || roundedAge < 18 || roundedAge > 99) {
          throw new Error('Advertiser age must be between 18 and 99.');
        }
        ageUpdate = roundedAge;
      }

      const cleanMobile = mobileNumber.trim();
      if (cleanMobile !== '' && !/^[+0-9()\-\s]{7,24}$/.test(cleanMobile)) {
        throw new Error('Mobile number must be 7-24 characters using digits, spaces, +, -, or parentheses.');
      }

      const payload: Partial<AdvertiserAccount> = {
        accountCode: cleanCode,
        advertiserName: cleanName,
        businessIdentifier: cleanBiz,
        email: cleanEmail,
        primaryState,
        primaryCity: cleanCity,
        targetZip: cleanZip,
        status,
        verificationStatus,
        availabilityStatus,
        environment,
        tokenBalance: clampedBalance,
        mobileNumber: cleanMobile,
        profilePhotoUrl,
        notes,
        lastSyncedAt: new Date().toISOString(),
      };
      if (ageUpdate !== undefined) {
        payload.age = ageUpdate;
      }
      await onSaveUpdates(account.id, payload);
      setMode('overview');
    } catch (err) {
      onNotify?.(
        'Save Failed',
        err instanceof Error ? err.message : 'Unable to save account updates.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateToken = async () => {
    if (!canManageAccounts) {
      onNotify?.('Permission Required', 'Only an Admin or the App Owner can generate or rotate tokens.', 'warning');
      return;
    }
    setGeneratingToken(true);
    try {
      const generated = await apiFetch<{
        plaintextTokenOnce: string;
        tokenPrefix: string;
        tokenHash: string;
        expiresAt: string;
      }>('/api/tokens/generate', {
        method: 'POST',
        body: JSON.stringify({ ttlDays: 90 }),
      });

      if (onSaveProfileTokenCredential) {
        await onSaveProfileTokenCredential({
          label: `${account.accountCode} Profile Token`,
          tokenKind: 'INTERNAL_APP_TOKEN',
          provider: 'MEGAMANAGER_INTERNAL',
          tokenPrefix: generated.tokenPrefix,
          tokenHash: generated.tokenHash,
          status: 'ACTIVE',
          health: 'HEALTHY',
          scopes: ['profile:tokens', 'ad:women_seek_men'],
          expiresAt: generated.expiresAt,
        });
      }

      await onSaveUpdates(account.id, {
        accountCode: account.accountCode,
        profileTokenPrefix: generated.tokenPrefix,
        lastSyncedAt: new Date().toISOString(),
      });

      onProfileTokenGenerated?.(account.id, generated.plaintextTokenOnce, generated.tokenPrefix);
      onNotify?.(
        'Profile Token Generated',
        `New SHA-256 profile token (${generated.tokenPrefix}...) attached to ${account.accountCode}.`,
        'success'
      );
    } catch (err) {
      onNotify?.(
        'Token Generation Failed',
        err instanceof Error ? err.message : 'Unable to generate profile token.',
        'error'
      );
    } finally {
      setGeneratingToken(false);
    }
  };

  const handleCopyToken = async () => {
    if (!ephemeralPlaintextToken) return;
    try {
      await navigator.clipboard.writeText(ephemeralPlaintextToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      onNotify?.('Copy Unavailable', 'Clipboard access was blocked by the browser.', 'warning');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
    >
      <motion.div
        initial={{ x: 36, opacity: 0.8 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto p-6 space-y-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {isSafeProfilePhotoUrl(profilePhotoUrl) ? (
              <img
                src={profilePhotoUrl}
                alt={`${account.advertiserName} profile`}
                className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-sm font-bold text-slate-600 dark:text-slate-300 shrink-0">
                {getAdvertiserInitials(account.advertiserName)}
              </div>
            )}
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className={DISPLAY_COLORS.code}>{account.accountCode}</span>
                <span aria-hidden="true">·</span>
                <span className={DISPLAY_COLORS.action}>
                  {account.environment === 'demo_sandbox' ? 'Legacy' : 'Production'}
                </span>
                {typeof account.age === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Age {account.age}</span>
                  </>
                )}
              </div>
              <h2 className={`text-xl font-bold truncate ${DISPLAY_COLORS.name}`}>
                {account.advertiserName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Business ID: <span className={DISPLAY_COLORS.code}>{account.businessIdentifier}</span>
                {(account.mobileNumber || matchedPhone) && (
                  <>
                    {' '}· Mobile: <span className={DISPLAY_COLORS.phone}>{account.mobileNumber || matchedPhone}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <TokensBadge balance={tokenBalance} size="md" title={`Profile Tokens: ${tokenBalance}`} />
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close account details"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action / Mode Bar: Choose Overview, Edit Profile, or Edit Account */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('overview')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                mode === 'overview' || !canManageAccounts
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Overview</span>
            </button>
            {canManageAccounts ? (
              <>
                <button
                  type="button"
                  onClick={() => setMode('edit_profile')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    mode === 'edit_profile'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('edit_account')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    mode === 'edit_account'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Edit Account</span>
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-500 dark:text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                <span>Saved permanently · Admin or Owner required to edit or remove</span>
              </span>
            )}
          </div>
          {canManageAccounts && mode !== 'overview' && (
            <button
              type="button"
              onClick={() => {
                resetEditsToAccount();
                setMode('overview');
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>

        {/* EDIT PROFILE PANEL */}
        {canManageAccounts && mode === 'edit_profile' && (
          <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/10 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Edit Advertiser Profile
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update display name, photo, age, email, mobile number, and US market location.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMode('edit_account')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Switch to Edit Account
              </button>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {isSafeProfilePhotoUrl(profilePhotoUrl) ? (
                  <img
                    src={profilePhotoUrl}
                    alt={`${advertiserName || account.advertiserName} profile`}
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-sm font-bold text-slate-600 dark:text-slate-300 shrink-0">
                    {getAdvertiserInitials(advertiserName || account.advertiserName)}
                  </div>
                )}
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Profile Photo (Upload from PC)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    JPG, PNG, WebP or GIF — resized automatically
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setProcessingPhoto(true);
                    try {
                      const dataUrl = await processProfilePhotoFile(file);
                      setProfilePhotoUrl(dataUrl);
                    } catch (err) {
                      onNotify?.(
                        'Photo Upload Error',
                        err instanceof Error ? err.message : 'Unable to load selected image.',
                        'error'
                      );
                    } finally {
                      setProcessingPhoto(false);
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={processingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{processingPhoto ? 'Processing...' : profilePhotoUrl ? 'Change Photo' : 'Upload from PC'}</span>
                </button>
                {profilePhotoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfilePhotoUrl('');
                      if (photoInputRef.current) photoInputRef.current.value = '';
                    }}
                    className="px-2.5 py-2 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Advertiser Name</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={advertiserName}
                  onChange={(e) => setAdvertiserName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="space-y-1">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Advertiser Age (Select or Enter 18+)
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Select advertiser age"
                    value={
                      ageInput !== '' && Number(ageInput) >= 18 && Number(ageInput) <= 75
                        ? String(Math.round(Number(ageInput)))
                        : ''
                    }
                    onChange={(e) => setAgeInput(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Not specified</option>
                    {Array.from({ length: 58 }, (_, idx) => 18 + idx).map((yr) => (
                      <option key={yr} value={String(yr)}>
                        {yr} yrs
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={18}
                    max={99}
                    value={ageInput}
                    onChange={(e) => setAgeInput(e.target.value)}
                    placeholder="18+"
                    aria-label="Enter advertiser age"
                    className="w-20 px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Associated Email</span>
                <input
                  required
                  type="email"
                  minLength={5}
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Mobile Number</span>
                <input
                  type="tel"
                  maxLength={24}
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="+1 (555) 234-5678"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">US State</span>
                <select
                  value={primaryState}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {US_STATES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.code} - {st.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">City</span>
                <select
                  value={primaryCity}
                  onChange={(e) => {
                    setPrimaryCity(e.target.value);
                    const match = stateCities.find((c) => c.name === e.target.value);
                    if (match?.zipCodes[0]) setTargetZip(match.zipCodes[0]);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {!stateCities.some((c) => c.name === primaryCity) && primaryCity && (
                    <option value={primaryCity}>{primaryCity}</option>
                  )}
                  {stateCities.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">ZIP Code</span>
                <input
                  required
                  minLength={5}
                  maxLength={10}
                  value={targetZip}
                  onChange={(e) => setTargetZip(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetEditsToAccount();
                  setMode('overview');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{saving ? 'Saving...' : 'Save Profile Changes'}</span>
              </button>
            </div>
          </div>
        )}

        {/* EDIT ACCOUNT PANEL */}
        {canManageAccounts && mode === 'edit_account' && (
          <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/10 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Edit Account Settings &amp; Status
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update account identifiers, statuses, environment, token balance, and admin notes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMode('edit_profile')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Switch to Edit Profile
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Unique Account ID</span>
                <input
                  required
                  minLength={3}
                  maxLength={40}
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Business Identifier</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={businessIdentifier}
                  onChange={(e) => setBusinessIdentifier(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Account Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AccountStatus)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                  <option value="PENDING_APPROVAL">PENDING_APPROVAL</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="DISABLED">DISABLED</option>
                  <option value="FAILED">FAILED</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Verification Status
                </span>
                <select
                  value={verificationStatus}
                  onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="VERIFIED_MANUAL">VERIFIED_MANUAL</option>
                  <option value="PENDING_CONFIRMATION">PENDING_CONFIRMATION</option>
                  <option value="UNVERIFIED">UNVERIFIED</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Availability Status</span>
                <select
                  value={availabilityStatus}
                  onChange={(e) => setAvailabilityStatus(e.target.value as AvailabilityStatus)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="AVAILABLE">AVAILABLE</option>
                  <option value="PAUSED">PAUSED</option>
                  <option value="RESTRICTED">RESTRICTED</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Environment</span>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as EnvironmentMode)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {account.environment === 'demo_sandbox' && <option value="demo_sandbox">Legacy</option>}
                  <option value="production">Production</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Profile Token Balance</span>
              <input
                type="number"
                min={0}
                max={1000000}
                value={tokenBalance}
                onChange={(e) => setTokenBalance(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Administrative Notes</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document advertiser authorization, compliance confirmation, or sync notes..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetEditsToAccount();
                  setMode('overview');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{saving ? 'Saving...' : 'Save Account Changes'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Core Profile Metadata (Overview) */}
        {(mode === 'overview' || !canManageAccounts) && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Email Address</span>
                <p className={`truncate ${DISPLAY_COLORS.email}`}>{account.email}</p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Mobile Number</span>
                <p className={account.mobileNumber || matchedPhone ? DISPLAY_COLORS.phone : 'text-xs text-slate-400'}>
                  {account.mobileNumber || matchedPhone || 'Not provided'}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Primary Location</span>
                <p className={DISPLAY_COLORS.location}>
                  {account.primaryCity}, {account.primaryState} · <span className="font-mono">{account.targetZip}</span>
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Age &amp; Availability</span>
                <p className="text-xs text-slate-800 dark:text-slate-200">
                  {typeof account.age === 'number' ? `Age ${account.age}` : 'Age not specified'} · {account.availabilityStatus}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Account Creation Date</span>
                <p className={`text-xs ${DISPLAY_COLORS.timestamp}`}>
                  {formatFirestoreTime(account.createdAt)}
                </p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">Last Synchronization</span>
                <p className={`text-xs ${DISPLAY_COLORS.timestamp}`}>
                  {account.lastSyncedAt ? new Date(account.lastSyncedAt).toLocaleString() : 'Pending initial sync'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Account Status &amp; Manual Verification
                </h3>
                <div className="flex items-center gap-2">
                  <StatusLabel status={account.status} />
                  <StatusLabel status={account.verificationStatus} />
                </div>
              </div>
              {account.notes && (
                <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  {account.notes}
                </p>
              )}
              {canManageAccounts && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setMode('edit_profile')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('edit_account')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Edit Account</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Generated Profile Token & Token Balance Widget */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Generated Profile Token &amp; Balance</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Displayed in profile with SHA-256 hashed verification stored securely in Token Management.
              </p>
            </div>
            <TokensBadge balance={tokenBalance} size="md" />
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
            <div className="min-w-0">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                Stored Token Prefix
              </span>
              <span className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate block">
                {account.profileTokenPrefix ? `${account.profileTokenPrefix}...` : 'Not generated yet'}
              </span>
            </div>
            {canManageAccounts && (
              <button
                type="button"
                onClick={() => void handleGenerateToken()}
                disabled={generatingToken}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${generatingToken ? 'animate-spin' : ''}`} />
                <span>{account.profileTokenPrefix ? 'Rotate' : 'Generate'}</span>
              </button>
            )}
          </div>

          {ephemeralPlaintextToken && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                  Generated Profile Token (Shown once in-session — copy if needed)
                </p>
                <p className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                  {ephemeralPlaintextToken}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap cursor-pointer"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Verification & KYC Checks */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            Verification &amp; KYC Checks ({accountVerifications.length})
          </h3>
          {accountVerifications.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No phone, 18+ age, AgeSmart.eu, identity, or KYC checks recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {accountVerifications.map((ver) => (
                <div key={ver.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className={DISPLAY_COLORS.category}>
                      {ver.verificationType} · {ver.providerName}
                    </p>
                    <p className={ver.providerRefId ? DISPLAY_COLORS.code : DISPLAY_COLORS.phone}>
                      {ver.providerRefId ? `Ref: ${ver.providerRefId}` : ver.phoneMasked || 'No ref ID'}
                    </p>
                    {ver.isDemoSimulated && (
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        DEMO ONLY · Simulated Test Result (Not Genuine Verification)
                      </p>
                    )}
                  </div>
                  <StatusLabel status={ver.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Assigned Advertisements */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            Assigned Advertisements ({assignedAds.length})
          </h3>
          {assignedAds.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No advertisements assigned yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {assignedAds.map((ad) => (
                <div key={ad.id} className="p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`text-sm truncate ${DISPLAY_COLORS.category}`}>{ad.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className={DISPLAY_COLORS.action}>{ad.category}</span> ·{' '}
                      <span className={DISPLAY_COLORS.location}>
                        {ad.targetCity}, {ad.targetState}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusLabel status={ad.status} />
                    {onEditAd && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditAd(ad);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Manually edit this advertisement"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Target Locations */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            Target Locations ({targetLocs.length})
          </h3>
          {targetLocs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Defaulting to primary location ({account.primaryCity}, {account.primaryState}).
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {targetLocs.map((loc) => (
                <div key={loc.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className={DISPLAY_COLORS.category}>{loc.campaignName}</p>
                    <p className={DISPLAY_COLORS.location}>
                      {loc.city}, {loc.stateCode} · ZIP <span className="font-mono">{loc.zipCode}</span>
                    </p>
                  </div>
                  <StatusLabel status={loc.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Activity History */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            Activity History ({accountLogs.length})
          </h3>
          {accountLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No audit history logged for this account yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {accountLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="p-3 text-xs space-y-0.5">
                  <p className="text-slate-800 dark:text-slate-200">{log.summary}</p>
                  <p className="text-slate-500 dark:text-slate-400">
                    <span className={DISPLAY_COLORS.action}>{log.action}</span> ·{' '}
                    <span className={DISPLAY_COLORS.email}>{log.actorEmail}</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
