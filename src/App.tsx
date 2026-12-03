import { AuthTransitionProvider } from "./contexts/AuthTransitionContext";
import { lazy, Suspense, useState, type ComponentType } from "react";
import { deferredView, EntryLoading } from "./components/ui/deferredView";
import { TrainingListSkeleton } from "./components/training/TrainingListSkeleton";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ERMESINDE_DEMO_PATH } from "../config/communityConsolePaths";
import { loadCommunityConsole, usesCommunityConsole } from "./routes/communityConsole";
import { useAuth } from "./contexts/AuthContext";
import { KPI_LEGACY_REDIRECTS } from "./pages/kpi-manager/kpiSections";
import { loadAppShell, loadLoginPage } from "./routes/entryViews";
import { AppIndexRedirect } from "./routes/AppIndexRedirect";
import { AuthGuard, RoleGuard, RootRedirect } from "./routes/guards";
import type { EnergyCommunity } from "./models/energy.model";
import type { SelectedEquipment } from "./models/energy.selectedEquipment";

const AppShell = deferredView(loadAppShell, <EntryLoading />);
const AccountDeletedPage = deferredView(() => import("./pages/AccountDeletedPage").then(module => module.AccountDeletedPage), <EntryLoading />);
const AccountAccessPage = deferredView(() => import("./pages/AccountAccessPage").then(module => module.AccountAccessPage), <EntryLoading />);
const PeoplePage = deferredView(() => import("./pages/PeoplePage").then(module => module.PeoplePage));
const AccountPage = deferredView(() => import("./pages/AccountPage").then(module => module.AccountPage));
const CommunitiesPage = deferredView(() => import("./pages/CommunitiesPage").then(module => module.CommunitiesPage), <EntryLoading />);
const LoginPage = deferredView(loadLoginPage, <EntryLoading />);
const NotificationsPage = deferredView(() => import("./pages/NotificationsPage").then(module => module.NotificationsPage));
const KpiManagerWorkspacePage = deferredView(() => import("./pages/KpiManagerWorkspacePage").then(module => module.KpiManagerWorkspacePage));
const RoleWorkspacePage = deferredView(() => import("./pages/RoleWorkspacePage").then(module => module.RoleWorkspacePage));
const CommunityLogsPage = deferredView(() => import("./pages/community/CommunityLogsPage").then(module => module.CommunityLogsPage));
const ProsumerFlexibilityPage = deferredView(() => import("./pages/community/ProsumerFlexibilityPage").then(module => module.ProsumerFlexibilityPage));
const LogsPage = deferredView(() => import("./pages/LogsPage").then(module => module.LogsPage));
const CommunityConsoleEntry = deferredView(loadCommunityConsole, <EntryLoading />);

function lazyPage(load: () => Promise<ComponentType>) {
    return lazy(async () => ({ default: await load() }));
}

const Dashboard = lazyPage(() => import("./pages/kpi-manager/Dashboard").then(module => module.Dashboard));
const KpiExplorer = lazyPage(() => import("./pages/kpi-manager/KpiExplorer").then(module => module.KpiExplorer));
const ComparePage = lazyPage(() => import("./pages/kpi-manager/ComparePage").then(module => module.ComparePage));
const SchedulerPage = lazyPage(() => import("./pages/kpi-manager/SchedulerPage").then(module => module.SchedulerPage));
const KpiLibraryPage = lazyPage(() => import("./pages/kpi-manager/KpiLibraryPage").then(module => module.KpiLibraryPage));
const DataProfilingPage = lazyPage(() => import("./pages/kpi-manager/DataProfilingPage").then(module => module.DataProfilingPage));
const AggregateReportPage = lazyPage(() => import("./pages/kpi-manager/AggregateReportPage").then(module => module.AggregateReportPage));
const CorrelationPage = lazyPage(() => import("./pages/kpi-manager/CorrelationPage").then(module => module.CorrelationPage));
const ThresholdPage = lazyPage(() => import("./pages/kpi-manager/ThresholdPage").then(module => module.ThresholdPage));
const PredictorWorkspacePage = lazyPage(() => import("./pages/PredictorWorkspacePage").then(module => module.PredictorWorkspacePage));
const ConfigsPage = lazyPage(() => import("./pages/ai/ConfigsPage").then(module => module.ConfigsPage));
const DatasetsPage = lazyPage(() => import("./pages/ai/DatasetsPage").then(module => module.DatasetsPage));
const JobDetailPage = lazyPage(() => import("./pages/ai/JobDetailPage").then(module => module.JobDetailPage));
const JobKpiComparePage = lazyPage(() => import("./pages/ai/JobKpiComparePage").then(module => module.JobKpiComparePage));
const JobsPage = lazyPage(() => {
    // Prepare the repeat navigation from the jobs list without holding the list open.
    void import("./pages/ai/JobDetailPage").catch(() => {});
    return import("./pages/ai/JobsPage").then(module => module.JobsPage);
});
const MapBuildings = lazy(() => import("./pages/community/CommunityMap/map"));

function WorkspacePageOutlet(): JSX.Element {
    return <Suspense fallback={<p role="status">Opening page…</p>}><Outlet /></Suspense>;
}

export default function App(): JSX.Element {
    return <AuthTransitionProvider><AppRoutes /></AuthTransitionProvider>;
}

function AppRoutes(): JSX.Element {
    const { session } = useAuth();
    const { pathname } = useLocation();
    const isRecManager = session?.role === "rec_manager";

    const [communityData, setCommunityData] = useState<EnergyCommunity | null>(null);
    const [selectedEquipment, setSelectedEquipment] = useState<SelectedEquipment[] | null>([]);

    const handleCommunityChange = (data: EnergyCommunity) => {
        if (!isRecManager) return;
        setCommunityData(data);
    };

    const handleSelectedEquipmentChange = (equipment: SelectedEquipment[]) => {
        if (!isRecManager) return;
        setSelectedEquipment(equipment);
    };

    if (usesCommunityConsole(session?.role, pathname)) return <CommunityConsoleEntry />;

    return (
        <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<AccountAccessPage recovery />} />
            <Route path="/account-access" element={<AccountAccessPage />} />
            <Route path="/account-deleted" element={<AccountDeletedPage />} />

            <Route element={<AuthGuard />}>
                <Route path="/communities" element={<CommunitiesPage />} />
                <Route element={<RoleGuard allowed={["rec_manager"]} />}>
                    <Route path={ERMESINDE_DEMO_PATH} element={<Navigate to="/communities" replace />} />
                </Route>

                <Route
                    path="/app"
                    element={
                        <AppShell
                            communityData={isRecManager ? communityData : null}
                            selectedEquipment={isRecManager ? selectedEquipment : null}
                            setSelectedEquipment={handleSelectedEquipmentChange}
                            onCommunityChange={handleCommunityChange}
                        />
                    }
                >
                    <Route element={<WorkspacePageOutlet />}>
                        <Route index element={<AppIndexRedirect />} />
                        <Route path="account" element={<AccountPage />} />
                        <Route path="logs" element={<LogsPage />} />
                        <Route path="notifications" element={<NotificationsPage />} />
                        <Route path="workspace" element={<RoleWorkspacePage />} />

                        <Route element={<RoleGuard allowed={["rec_manager", "prosumer"]} />}>
                            <Route path="people" element={<PeoplePage />} />
                            <Route path="community">
                                <Route index element={<Navigate to="dashboard" replace />} />
                                <Route path="dashboard" element={<></>} />
                                <Route path="inventory" element={<></>} />
                                <Route path="topology" element={<MapBuildings community={isRecManager ? communityData : null} />} />
                                <Route path="logs" element={<CommunityLogsPage />} />
                                <Route element={<RoleGuard allowed={["prosumer"]} />}>
                                    <Route path="flexibility" element={<ProsumerFlexibilityPage />} />
                                </Route>
                            </Route>
                        </Route>

                        <Route element={<RoleGuard allowed={["ai_manager", "training_manager"]} />}>
                            <Route path="ai">
                                <Route index element={<Navigate to="jobs" replace />} />
                                <Route path="jobs" element={<JobsPage />} />
                                <Route path="jobs/compare" element={<JobKpiComparePage />} />
                                <Route path="jobs/:jobId" element={<JobDetailPage />} />
                                <Route path="datasets" element={<Suspense fallback={<TrainingListSkeleton kind="datasets" />}><DatasetsPage /></Suspense>} />
                                <Route path="configs" element={<ConfigsPage />} />
                                <Route path="deploy/*" element={<Navigate to="/app/ai/jobs" replace />} />
                            </Route>
                        </Route>

                        <Route element={<RoleGuard allowed={["predictor"]} />}>
                            <Route path="predictor/*" element={<PredictorWorkspacePage />} />
                        </Route>

                        <Route element={<RoleGuard allowed={["kpi_manager"]} />}>
                            <Route path="kpi-manager" element={<KpiManagerWorkspacePage />}>
                                <Route index element={<Navigate to="overview" replace />} />
                                <Route path="overview" element={<Dashboard />} />
                                <Route path="analysis">
                                    <Route index element={<Navigate to="compare" replace />} />
                                    <Route path="compare" element={<ComparePage />} />
                                    <Route path="correlations" element={<CorrelationPage />} />
                                    <Route path="reports" element={<AggregateReportPage />} />
                                </Route>
                                <Route path="data-quality" element={<DataProfilingPage />} />
                                <Route path="automation">
                                    <Route index element={<Navigate to="scheduler" replace />} />
                                    <Route path="scheduler" element={<SchedulerPage />} />
                                    <Route path="alerts" element={<ThresholdPage />} />
                                </Route>
                                <Route path="catalogue">
                                    <Route index element={<Navigate to="library" replace />} />
                                    <Route path="library" element={<KpiLibraryPage />} />
                                    <Route path="explorer" element={<KpiExplorer />} />
                                </Route>
                                {Object.entries(KPI_LEGACY_REDIRECTS).map(([legacy, target]) => (
                                    <Route key={legacy} path={legacy} element={<Navigate to={target} replace />} />
                                ))}
                            </Route>
                        </Route>
                    </Route>
                </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}
