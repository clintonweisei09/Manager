import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { MotionConfig } from 'motion/react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthGateScreen } from './components/GoogleSignInButton.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { AccountsView } from './components/AccountsView.tsx';
import { VerificationManagementView } from './components/VerificationManagementView.tsx';
import { IntegrationsView } from './components/IntegrationsView.tsx';
import { EmailConnectionsView } from './components/EmailConnectionsView.tsx';
import { AdvertisementsView } from './components/AdvertisementsView.tsx';
import { CampaignsView } from './components/CampaignsView.tsx';
import { USLocationsView } from './components/USLocationsView.tsx';
import { AutomationView } from './components/AutomationView.tsx';
import { TokenManagementView } from './components/TokenManagementView.tsx';
import { ActivityLogsView } from './components/ActivityLogsView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { BackendDatabaseConsole } from './components/BackendDatabaseConsole.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { ToastContainer, type ToastMessage } from './components/ToastContainer.tsx';
import { apiFetch } from './lib/apiClient.ts';
import {
  auth,
  clearCachedGoogleAccessToken,
  formatFirebaseAuthError,
  getCachedGoogleAccessToken,
  reconnectGmailOAuth,
  signInWithGoogle,
  signOutUser,
  subscribeAuthState,
  testConnection,
} from './lib/firebase.ts';
import {
  addNotification,
  appendAutomationLog,
  createAdLocation,
  createAdvertisement,
  createAdvertiserAccount,
  createAutomationTask,
  createEmailConnection,
  createTemplate,
  createVerificationRecord,
  deleteAdLocation,
  deleteAdvertisement,
  deleteAdvertiserAccount,
  ensureUserProfile,
  genericCreateDocument,
  genericDeleteDocument,
  genericUpdateDocument,
  getOrCreateBrowserVisitorId,
  markNotificationRead,
  recordAuditLog,
  recordWebsiteVisit,
  resolveApprovalRequest,
  saveIntegrationCredential,
  seedTenAuthorizedDemoRecords,
  submitApprovalRequest,
  subscribeCollection,
  subscribeSiteMetrics,
  updateAdvertisement,
  updateAdvertiserAccount,
  updateAutomationTask,
  updateEmailConnection,
  updateIntegrationCredential,
  updateUserRole,
  updateVerificationRecord,
} from './lib/firestoreService.ts';
import type {
  Advertisement,
  AdvertisementLocation,
  AdvertisementTemplate,
  AdvertiserAccount,
  ApprovalRequest,
  AuditLog,
  AutomationLog,
  AutomationTask,
  EmailConnection,
  IntegrationCredential,
  NavSection,
  NotificationItem,
  SiteMetrics,
  UserProfile,
  VerificationRecord,
} from './types/megamanager.ts';

function MegaManagerShell() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(() =>
    getCachedGoogleAccessToken()
  );

  // Default directly to Accounts (no Dashboard on front page; Backend & Database is in Sidebar)
  const [activeSection, setActiveSection] = useState<NavSection>('accounts');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);

  const [siteMetrics, setSiteMetrics] = useState<SiteMetrics>({ totalVisitors: 0, totalViews: 0 });
  const authGateVisitRecordedRef = useRef(false);
  const signedInVisitRecordedRef = useRef<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('mm_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [seeding, setSeeding] = useState(false);
  const listenerErrorsRef = useRef<Set<string>>(new Set());
  const testedConnectionRef = useRef(false);

  const [integrationsStatus, setIntegrationsStatus] = useState<{
    geminiConfigured: boolean;
    mapsConfigured: boolean;
    mapsBrowserKey: string;
    gmailOAuthSupported: boolean;
    integrationsTabEnabled: boolean;
  }>({
    geminiConfigured: false,
    mapsConfigured: Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY),
    mapsBrowserKey: String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''),
    gmailOAuthSupported: true,
    integrationsTabEnabled: false,
  });

  // Firestore Real-time Collections State
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [accounts, setAccounts] = useState<AdvertiserAccount[]>([]);
  const [emailConnections, setEmailConnections] = useState<EmailConnection[]>([]);
  const [advertisements, setAdvertisements] = useState<Advertisement[]>([]);
  const [templates, setTemplates] = useState<AdvertisementTemplate[]>([]);
  const [locations, setLocations] = useState<AdvertisementLocation[]>([]);
  const [automationTasks, setAutomationTasks] = useState<AutomationTask[]>([]);
  const [automationLogs, setAutomationLogs] = useState<AutomationLog[]>([]);
  const [credentials, setCredentials] = useState<IntegrationCredential[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<ApprovalRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [verifications, setVerifications] = useState<VerificationRecord[]>([]);

  const pushToast = useCallback(
    (title: string, description: string, type: ToastMessage['type'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  // Theme class sync
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('mm_theme', theme);
  }, [theme]);

  const initializedUidRef = useRef<string | null>(null);

  const initializeSignedInUser = useCallback(
    async (nextUser: User | null) => {
      if (!nextUser || !nextUser.email) {
        initializedUidRef.current = null;
        return;
      }
      if (!nextUser.emailVerified) {
        pushToast(
          'Email Verification Required',
          'Please verify your Google account email address before syncing workspace records.',
          'warning'
        );
        return;
      }
      if (initializedUidRef.current === nextUser.uid) {
        return;
      }
      initializedUidRef.current = nextUser.uid;
      try {
        if (!testedConnectionRef.current) {
          testedConnectionRef.current = true;
          await testConnection();
        }
        await ensureUserProfile(nextUser.uid, nextUser.email, nextUser.displayName || '');
        apiFetch<{
          geminiConfigured: boolean;
          mapsConfigured: boolean;
          mapsBrowserKey?: string;
          gmailOAuthSupported: boolean;
          integrationsTabEnabled?: boolean;
        }>('/api/integrations/status')
          .then((statusRes) => {
            setIntegrationsStatus((prev) => ({
              geminiConfigured: Boolean(statusRes.geminiConfigured),
              mapsConfigured: Boolean(statusRes.mapsConfigured || prev.mapsConfigured),
              mapsBrowserKey: statusRes.mapsBrowserKey || prev.mapsBrowserKey,
              gmailOAuthSupported: Boolean(statusRes.gmailOAuthSupported),
              integrationsTabEnabled: Boolean(statusRes.integrationsTabEnabled),
            }));
          })
          .catch(() => {
            // Optional backend status check failure must not block workspace
          });
      } catch (err) {
        initializedUidRef.current = null;
        console.error('Initialization error:', err);
        pushToast(
          'Firestore Initialization Warning',
          err instanceof Error ? err.message : 'Unable to initialize Firestore profile.',
          'warning'
        );
      }
    },
    [pushToast]
  );

  // Auth subscription & Firestore connection verification
  useEffect(() => {
    const unsub = subscribeAuthState(async (nextUser, nextToken) => {
      setUser(nextUser);
      setGoogleAccessToken((prev) => nextToken ?? (nextUser ? prev : null));
      setAuthReady(true);
      await initializeSignedInUser(nextUser);
    });
    return () => unsub();
  }, [initializeSignedInUser]);

  // Website visitor & total looks tracking (works both on public AuthGate and persistent Firestore when signed in)
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      if (authGateVisitRecordedRef.current) return;
      authGateVisitRecordedRef.current = true;
      const visitorId = getOrCreateBrowserVisitorId();
      fetch('/api/metrics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { totalVisitors?: number; totalViews?: number } | null) => {
          if (data && typeof data.totalVisitors === 'number' && typeof data.totalViews === 'number') {
            setSiteMetrics({ totalVisitors: data.totalVisitors, totalViews: data.totalViews });
          }
        })
        .catch(() => {});
      return;
    }

    const unsubMetrics = subscribeSiteMetrics((metrics) => {
      setSiteMetrics(metrics);
    });

    if (signedInVisitRecordedRef.current !== user.uid) {
      signedInVisitRecordedRef.current = user.uid;
      void recordWebsiteVisit(authGateVisitRecordedRef.current).then((updated) => {
        if (updated) {
          setSiteMetrics(updated);
        }
      });
    }

    return () => unsubMetrics();
  }, [authReady, user]);

  const userEmail = user?.email || '';
  const isBootstrappedAdmin = userEmail.toLowerCase() === 'clintonweisei02@gmail.com';

  const currentUserProfile = useMemo(
    () => users.find((u) => u.uid === user?.uid) || null,
    [users, user]
  );

  const isSuperAdmin =
    isBootstrappedAdmin ||
    (currentUserProfile?.role === 'super_admin' && currentUserProfile?.status === 'ACTIVE');

  const effectiveRole: UserProfile['role'] = isSuperAdmin
    ? 'super_admin'
    : currentUserProfile?.status === 'SUSPENDED'
    ? 'reviewer'
    : currentUserProfile?.role || 'reviewer';

  const canApprove =
    isSuperAdmin ||
    (effectiveRole === 'admin' && currentUserProfile?.status === 'ACTIVE');

  // Firestore Real-time Subscriptions (super_admin & active admins receive unrestricted operational streams)
  useEffect(() => {
    if (!user || !user.emailVerified) return;
    const ownerId = user.uid;
    const hasWorkspaceReadAccess = isSuperAdmin || canApprove;
    listenerErrorsRef.current.clear();

    const handleCollectionError = (colName: string) => (err: Error) => {
      if (listenerErrorsRef.current.has(colName)) return;
      listenerErrorsRef.current.add(colName);
      let friendly = err.message;
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        if (parsed.error) friendly = parsed.error;
      } catch {
        // Keep raw message if not serialized JSON
      }
      pushToast(`Firestore Sync (${colName})`, friendly, 'error');
    };

    const unsubs = [
      subscribeCollection<UserProfile>('users', ownerId, isSuperAdmin, setUsers, handleCollectionError('users')),
      subscribeCollection<AdvertiserAccount>(
        'advertiser_accounts',
        ownerId,
        hasWorkspaceReadAccess,
        setAccounts,
        handleCollectionError('advertiser_accounts')
      ),
      subscribeCollection<EmailConnection>(
        'email_connections',
        ownerId,
        hasWorkspaceReadAccess,
        setEmailConnections,
        handleCollectionError('email_connections')
      ),
      subscribeCollection<Advertisement>(
        'advertisements',
        ownerId,
        hasWorkspaceReadAccess,
        setAdvertisements,
        handleCollectionError('advertisements')
      ),
      subscribeCollection<AdvertisementTemplate>(
        'advertisement_templates',
        ownerId,
        hasWorkspaceReadAccess,
        setTemplates,
        handleCollectionError('advertisement_templates')
      ),
      subscribeCollection<AdvertisementLocation>(
        'advertisement_locations',
        ownerId,
        hasWorkspaceReadAccess,
        setLocations,
        handleCollectionError('advertisement_locations')
      ),
      subscribeCollection<AutomationTask>(
        'automation_tasks',
        ownerId,
        hasWorkspaceReadAccess,
        setAutomationTasks,
        handleCollectionError('automation_tasks')
      ),
      subscribeCollection<AutomationLog>(
        'automation_logs',
        ownerId,
        hasWorkspaceReadAccess,
        setAutomationLogs,
        handleCollectionError('automation_logs')
      ),
      subscribeCollection<IntegrationCredential>(
        'integration_credentials',
        ownerId,
        hasWorkspaceReadAccess,
        setCredentials,
        handleCollectionError('integration_credentials')
      ),
      subscribeCollection<ApprovalRequest>(
        'approval_requests',
        ownerId,
        hasWorkspaceReadAccess,
        setApprovalRequests,
        handleCollectionError('approval_requests')
      ),
      subscribeCollection<AuditLog>(
        'audit_logs',
        ownerId,
        hasWorkspaceReadAccess,
        setAuditLogs,
        handleCollectionError('audit_logs')
      ),
      subscribeCollection<NotificationItem>(
        'notifications',
        ownerId,
        isSuperAdmin,
        setNotifications,
        handleCollectionError('notifications')
      ),
      subscribeCollection<VerificationRecord>(
        'verification_records',
        ownerId,
        hasWorkspaceReadAccess,
        setVerifications,
        handleCollectionError('verification_records')
      ),
    ];

    return () => {
      for (const u of unsubs) u();
    };
  }, [user, isSuperAdmin, canApprove, pushToast]);

  const scopedCollections = useMemo(
    () => ({
      advertiser_accounts: accounts,
      advertisements,
      verification_records: verifications,
      automation_tasks: automationTasks,
      integration_credentials: credentials,
      email_connections: emailConnections,
      advertisement_locations: locations,
      advertisement_templates: templates,
      approval_requests: approvalRequests,
      audit_logs: auditLogs,
      automation_logs: automationLogs,
      notifications,
      users,
    }),
    [
      accounts,
      advertisements,
      verifications,
      automationTasks,
      credentials,
      emailConnections,
      locations,
      templates,
      approvalRequests,
      auditLogs,
      automationLogs,
      notifications,
      users,
    ]
  );

  const pendingApprovalCount = useMemo(
    () => approvalRequests.filter((r) => r.status === 'PENDING').length,
    [approvalRequests]
  );

  const pendingVerificationCount = useMemo(
    () =>
      verifications.filter(
        (v) => v.status === 'PENDING' || v.status === 'CONFIGURATION_REQUIRED'
      ).length,
    [verifications]
  );

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogle();
      setUser(res.user);
      setGoogleAccessToken(getCachedGoogleAccessToken());
      void initializeSignedInUser(res.user);
      pushToast('Signed In', `Authenticated as ${res.user.email}`, 'success');
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleReconnectGmail = async (): Promise<string | null> => {
    const res = await reconnectGmailOAuth();
    if (!user) {
      setUser(res.user);
      await initializeSignedInUser(res.user);
    }
    setGoogleAccessToken(res.accessToken);
    return res.email;
  };

  const handleSeedDemo = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await seedTenAuthorizedDemoRecords(user.uid, userEmail);
      pushToast(
        '10 Sample Accounts Loaded',
        'Populated Firestore with 10 sample advertiser accounts and supporting records.',
        'success'
      );
    } catch (err) {
      let friendly = err instanceof Error ? err.message : 'Unable to write sample records.';
      try {
        const parsed = JSON.parse(friendly) as { error?: string; path?: string };
        if (parsed.error) {
          friendly = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
        }
      } catch {
        // Use raw message
      }
      pushToast('Seed Failed', friendly, 'error');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">Initializing MegaManager workspace...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGateScreen
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        siteMetrics={siteMetrics}
      />
    );
  }

  const effectiveSection: NavSection =
    activeSection === 'integrations' && !integrationsStatus.integrationsTabEnabled
      ? 'accounts'
      : activeSection;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      <Sidebar
        activeSection={effectiveSection}
        onSelect={(section) => {
          if (section === 'integrations' && !integrationsStatus.integrationsTabEnabled) {
            return;
          }
          setActiveSection(section);
        }}
        showIntegrations={integrationsStatus.integrationsTabEnabled}
        pendingApprovalCount={pendingApprovalCount}
        pendingVerificationCount={pendingVerificationCount}
        unreadNotifications={unreadNotifications}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeSection={effectiveSection}
          userEmail={userEmail}
          userRole={effectiveRole}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          siteMetrics={siteMetrics}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onSignOut={() => void signOutUser()}
        />

        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">
          {effectiveSection === 'accounts' && (
            <AccountsView
              accounts={accounts}
              advertisements={advertisements}
              locations={locations}
              auditLogs={auditLogs}
              verifications={verifications}
              canManageAccounts={canApprove}
              canEditAccounts={isBootstrappedAdmin}
              onCreateAccount={(payload) => createAdvertiserAccount(user.uid, userEmail, payload)}
              onUpdateAccount={(id, updates) => updateAdvertiserAccount(id, user.uid, userEmail, updates)}
              onDeleteAccount={(id, accountCode) =>
                deleteAdvertiserAccount(id, user.uid, userEmail, accountCode)
              }
              onAutoPostAd={(payload) => createAdvertisement(user.uid, userEmail, payload)}
              onSaveProfileTokenCredential={async (payload) => {
                await saveIntegrationCredential(user.uid, userEmail, payload);
              }}
              onEditAd={(ad) => {
                setEditingAdId(ad.id);
                setActiveSection('advertisements');
              }}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'verifications' && (
            <VerificationManagementView
              verifications={verifications}
              accounts={accounts}
              userEmail={userEmail}
              canApprove={canApprove}
              integrationsTabEnabled={integrationsStatus.integrationsTabEnabled}
              onCreateVerification={(payload) => createVerificationRecord(user.uid, userEmail, payload)}
              onUpdateVerification={(id, updates, actionLabel) =>
                updateVerificationRecord(id, user.uid, userEmail, updates, actionLabel)
              }
              onNotifyAdmins={(title, message, severity) =>
                addNotification(user.uid, title, message, severity)
              }
              onScheduleReminderTask={async (payload) => {
                await createAutomationTask(user.uid, payload);
              }}
              onNavigate={setActiveSection}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'integrations' && integrationsStatus.integrationsTabEnabled && (
            <IntegrationsView
              canManage={canApprove}
              onNavigate={setActiveSection}
              onLogAdminAudit={async (action, summary) => {
                const activeUid = auth.currentUser?.uid || user.uid;
                const activeEmail = auth.currentUser?.email || userEmail;
                await recordAuditLog(activeUid, activeUid, activeEmail, action, 'integrations', 'system', summary);
              }}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'emails' && (
            <EmailConnectionsView
              connections={emailConnections}
              googleAccessToken={googleAccessToken}
              userEmail={userEmail}
              onReconnectGoogle={handleReconnectGmail}
              onClearGoogleToken={() => {
                clearCachedGoogleAccessToken();
                setGoogleAccessToken(null);
              }}
              onCreateConnection={async (email) => {
                const activeUid = auth.currentUser?.uid || user.uid;
                const activeEmail = auth.currentUser?.email || userEmail;
                await createEmailConnection(activeUid, activeEmail, {
                  email,
                  provider: 'google_gmail_oauth',
                  connectionHealth: 'HEALTHY',
                  verificationStatus: 'CONFIRMED',
                  confirmationMessageCount: 0,
                  environment: 'production',
                });
              }}
              onUpdateConnection={(id, updates) => updateEmailConnection(id, updates)}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'advertisements' && (
            <AdvertisementsView
              advertisements={advertisements}
              templates={templates}
              accounts={accounts}
              approvalRequests={approvalRequests}
              verifications={verifications}
              userEmail={userEmail}
              canApprove={canApprove}
              onCreateAd={(payload) => createAdvertisement(user.uid, userEmail, payload)}
              onUpdateAd={(id, updates) => updateAdvertisement(id, user.uid, userEmail, updates)}
              onDeleteAd={(id) => deleteAdvertisement(id, user.uid, userEmail)}
              onCreateTemplate={async (payload) => {
                await createTemplate(user.uid, payload);
              }}
              onSubmitApproval={async (payload) => {
                await submitApprovalRequest(user.uid, userEmail, payload);
                try {
                  await addNotification(
                    user.uid,
                    'Approval Requested',
                    `${payload.requestType} submitted for "${payload.targetTitle}".`,
                    'info'
                  );
                } catch (notifyErr) {
                  console.warn('Non-fatal approval notification error:', notifyErr);
                }
              }}
              onNavigateToVerifications={() => setActiveSection('verifications')}
              initialEditAdId={editingAdId}
              onConsumeInitialEditAd={() => setEditingAdId(null)}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'campaigns' && (
            <CampaignsView
              advertisements={advertisements}
              locations={locations}
              accounts={accounts}
              approvalRequests={approvalRequests}
              verifications={verifications}
              userEmail={userEmail}
              canApprove={canApprove}
              onResolveApproval={async (req, decision, notes, evidence) => {
                await resolveApprovalRequest(req.id, user.uid, userEmail, decision, notes, evidence);
                if (req.requestType === 'PUBLISH_AD' && req.targetId && advertisements.some((a) => a.id === req.targetId)) {
                  try {
                    await updateAdvertisement(req.targetId, user.uid, userEmail, {
                      status: decision === 'APPROVED' ? 'PUBLISHED_CONFIRMED' : 'REJECTED',
                      confirmationRef: evidence || req.confirmationEvidence || '',
                    });
                  } catch (adErr) {
                    console.warn('Linked advertisement update skipped:', adErr);
                  }
                }
              }}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'locations' && (
            <USLocationsView
              mapsApiKey={integrationsStatus.mapsBrowserKey}
              locations={locations}
              advertisements={advertisements}
              onAssignLocation={async (payload) => {
                await createAdLocation(user.uid, userEmail, payload);
              }}
              onDeleteLocation={(id) => deleteAdLocation(id)}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'automation' && (
            <AutomationView
              tasks={automationTasks}
              logs={automationLogs}
              onCreateTask={async (payload) => {
                await createAutomationTask(user.uid, payload);
              }}
              onUpdateTask={(id, updates) => updateAutomationTask(id, updates)}
              onAppendLog={(payload) => appendAutomationLog(user.uid, payload)}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'tokens' && (
            <TokenManagementView
              credentials={credentials}
              integrationsStatus={integrationsStatus}
              onCreateTokenRecord={async (payload) => {
                await saveIntegrationCredential(user.uid, userEmail, payload);
              }}
              onUpdateTokenRecord={(id, updates, actionLabel) =>
                updateIntegrationCredential(id, user.uid, userEmail, updates, actionLabel)
              }
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'logs' && (
            <ActivityLogsView
              auditLogs={auditLogs}
              notifications={notifications}
              onMarkNotificationRead={(id) => markNotificationRead(id)}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'reports' && (
            <ReportsView
              accounts={accounts}
              advertisements={advertisements}
              locations={locations}
              approvals={approvalRequests}
              auditLogs={auditLogs}
              verifications={verifications}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'backend_db' && (
            <BackendDatabaseConsole
              embedded
              userUid={user.uid}
              userEmail={userEmail}
              userRole={effectiveRole}
              isSuperAdmin={isSuperAdmin}
              canManageAccounts={canApprove}
              canEditAccounts={isBootstrappedAdmin}
              collections={scopedCollections}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
              onCreateAccount={(payload) => createAdvertiserAccount(user.uid, userEmail, payload)}
              onUpdateAccount={(id, updates) => updateAdvertiserAccount(id, user.uid, userEmail, updates)}
              onDeleteAccount={(id, accountCode) =>
                deleteAdvertiserAccount(id, user.uid, userEmail, accountCode)
              }
              onGenericCreateDoc={(collectionName, payload) =>
                genericCreateDocument(collectionName, payload, user.uid, userEmail)
              }
              onGenericUpdateDoc={(collectionName, docId, patch) =>
                genericUpdateDocument(collectionName, docId, patch, user.uid, userEmail, isSuperAdmin)
              }
              onGenericDeleteDoc={(collectionName, docId) =>
                genericDeleteDocument(collectionName, docId, user.uid, userEmail, isSuperAdmin)
              }
              onUpdateUserRole={(targetUid, role, status) =>
                updateUserRole(targetUid, user.uid, userEmail, role, status)
              }
              googleAccessToken={googleAccessToken}
              onAuthorizeGmail={handleReconnectGmail}
              onNotify={pushToast}
            />
          )}

          {effectiveSection === 'settings' && (
            <SettingsView
              currentUserProfile={currentUserProfile}
              users={users}
              isSuperAdmin={isSuperAdmin}
              theme={theme}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              onUpdateUserRole={(targetUid, role, status) =>
                updateUserRole(targetUid, user.uid, userEmail, role, status)
              }
              onOpenBackendDb={() => setActiveSection('backend_db')}
              onNotify={pushToast}
            />
          )}
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <MegaManagerShell />
      </MotionConfig>
    </ErrorBoundary>
  );
}
