import type { UserRole } from '../types';
import { isCommunityConsolePath } from '../../config/communityConsolePaths';
export { isCommunityConsolePath, communityConsoleTarget } from '../../config/communityConsolePaths';

export function usesCommunityConsole(role: UserRole | undefined, path: string): boolean {
  if (role === 'rec_manager' && path.split(/[?#]/, 1)[0].replace(/\/$/, '') === '/app/account') return true;
  return (role === 'rec_manager' || role === 'prosumer') && isCommunityConsolePath(path);
}

export const loadCommunityConsole = () => import("./CommunityConsoleEntry").then(module => module.CommunityConsoleEntry);
