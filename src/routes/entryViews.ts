export const loadLoginPage = () => import('../pages/LoginPage').then(module => module.LoginPage);
export const loadAppShell = () => import('../components/layout/AppShell').then(module => module.AppShell);
export const loadJobs = () => import('../pages/ai/JobsPage').then(module => module.JobsPage);
export const loadPredictor = () => import('../pages/PredictorWorkspacePage').then(module => module.PredictorWorkspacePage);
export const loadKpiWorkspace = () => import('../pages/KpiManagerWorkspacePage').then(module => module.KpiManagerWorkspacePage);
export const loadKpiDashboard = () => import('../pages/kpi-manager/Dashboard').then(module => module.Dashboard);

export function prepareAppRoute(path: string) {
  const view = path === '/app/ai/jobs' ? loadJobs()
    : path === '/app/predictor' ? loadPredictor()
    : path === '/app/kpi-manager' || path === '/app/kpi-manager/overview' ? Promise.all([loadKpiWorkspace(), loadKpiDashboard()])
    : undefined;
  return Promise.all([loadAppShell(), view]);
}
