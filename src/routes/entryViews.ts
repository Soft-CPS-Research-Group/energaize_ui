export const loadLoginPage = () => import('../pages/LoginPage').then(module => module.LoginPage);
export const loadAppShell = () => import('../components/layout/AppShell').then(module => module.AppShell);
