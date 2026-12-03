import type { UserRole } from '../types';
import { ERMESINDE_DEMO_PATH, isCommunityConsolePath } from '../../config/communityConsolePaths';
export const loadCommunityConsole = () => import('./CommunityConsoleEntry').then(module => module.CommunityConsoleEntry);
export const loadErmesindeDemo = () => import('../console/ErmesindeDemoWorkspace').then(module => module.ErmesindeDemoContent);

export { isCommunityConsolePath, communityConsoleTarget } from '../../config/communityConsolePaths';

export function usesCommunityConsole(role: UserRole | undefined, path: string): boolean {
  if (path.replace(/\/$/, '') === ERMESINDE_DEMO_PATH) return role === 'rec_manager';
  return (role === 'rec_manager' || role === 'prosumer') && isCommunityConsolePath(path);
}

