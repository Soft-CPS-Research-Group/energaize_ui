import { AuthTransitionProvider } from "./contexts/AuthTransitionContext";
import { useState } from "react";
import { deferredView, EntryLoading } from "./components/ui/deferredView";
import { loadLoginPage, loadAppShell, loadJobs, loadPredictor, loadKpiWorkspace, loadKpiDashboard } from "./routes/entryViews";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { accountPages } from "./routes/accountPages";
import { usesCommunityConsole, loadCommunityConsole } from "./routes/communityConsole";
import { useAuth } from "./contexts/AuthContext";
import { AccountDeletedPage } from "./pages/AccountDeletedPage";
import { AccountAccessPage } from "./pages/AccountAccessPage";

import { KPI_LEGACY_REDIRECTS } from "./pages/kpi-manager/kpiSections";
import { AppIndexRedirect } from "./routes/AppIndexRedirect";
import { AuthGuard, RoleGuard, RootRedirect } from "./routes/guards";
import type { EnergyCommunity } from "./models/energy.model";
import type { SelectedEquipment } from "./models/energy.selectedEquipment";

const { '/app/account': AccountPage, '/app/people': PeoplePage, '/app/notifications': NotificationsPage } = accountPages;
const CommunityConsoleEntry = deferredView(loadCommunityConsole, <EntryLoading />);
const LoginPage = deferredView(loadLoginPage, <EntryLoading />);
const AppShell = deferredView(loadAppShell, <EntryLoading />);
const CommunitiesPage = deferredView(() => import("./pages/CommunitiesPage").then(module => module.CommunitiesPage));
const Dashboard = deferredView(loadKpiDashboard, <EntryLoading />);
const KpiExplorer = deferredView(() => import("./pages/kpi-manager/KpiExplorer").then(module => module.KpiExplorer));
const ComparePage = deferredView(() => import("./pages/kpi-manager/ComparePage").then(module => module.ComparePage));
const SchedulerPage = deferredView(() => import("./pages/kpi-manager/SchedulerPage").then(module => module.SchedulerPage));
const KpiLibraryPage = deferredView(() => import("./pages/kpi-manager/KpiLibraryPage").then(module => module.KpiLibraryPage));
const DataProfilingPage = deferredView(() => import("./pages/kpi-manager/DataProfilingPage").then(module => module.DataProfilingPage));
const AggregateReportPage = deferredView(() => import("./pages/kpi-manager/AggregateReportPage").then(module => module.AggregateReportPage));
const CorrelationPage = deferredView(() => import("./pages/kpi-manager/CorrelationPage").then(module => module.CorrelationPage));
const ThresholdPage = deferredView(() => import("./pages/kpi-manager/ThresholdPage").then(module => module.ThresholdPage));
const LogsPage = deferredView(() => import("./pages/LogsPage").then(module => module.LogsPage));

const PredictorWorkspacePage = deferredView(loadPredictor, <EntryLoading />);
const KpiManagerWorkspacePage = deferredView(loadKpiWorkspace, <EntryLoading />);
const RoleWorkspacePage = deferredView(() => import("./pages/RoleWorkspacePage").then(module => module.RoleWorkspacePage));
const CommunityLogsPage = deferredView(() => import("./pages/community/CommunityLogsPage").then(module => module.CommunityLogsPage));
const ProsumerFlexibilityPage = deferredView(() => import("./pages/community/ProsumerFlexibilityPage").then(module => module.ProsumerFlexibilityPage));
const ConfigsPage = deferredView(() => import("./pages/ai/ConfigsPage").then(module => module.ConfigsPage));
const DatasetsPage = deferredView(() => import("./pages/ai/DatasetsPage").then(module => module.DatasetsPage));
const JobDetailPage = deferredView(() => import("./pages/ai/JobDetailPage").then(module => module.JobDetailPage));
const JobKpiComparePage = deferredView(() => import("./pages/ai/JobKpiComparePage").then(module => module.JobKpiComparePage));
const JobsPage = deferredView(loadJobs, <EntryLoading />);
const MapBuildings = deferredView(() => import("./pages/community/CommunityMap/map").then(module => module.default));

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

    if (isRecManager) {
        const path = pathname.replace(/\/$/, '');
        if (path === '/app/workspace' || path === '/app') return <Navigate to="/communities" replace />;
        if (path === '/app/people') return <Navigate to="/app/community/people" replace />;
        if (path === '/app/logs' || path === '/app/community/logs') {
            return <Navigate to="/communities" replace state={{ openActivity: true }} />;
        }
    }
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
                            <Route element={<RoleGuard allowed={["rec_manager"]} />}>
                                <Route path="people" element={<CommunityConsoleEntry />} />
                                <Route path="administration" element={<CommunityConsoleEntry />} />
                                <Route path="users" element={<Navigate to="/app/community/administration" replace />} />
                                <Route path="settings" element={<CommunityConsoleEntry />} />
                            </Route>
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
                            <Route path="datasets" element={<DatasetsPage />} />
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

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}
