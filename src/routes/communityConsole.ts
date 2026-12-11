import type { UserRole } from '../types';
import { accountPagePath, isCommunityConsolePath } from '../../config/communityConsolePaths';
export { isCommunityConsolePath, communityConsoleTarget } from '../../config/communityConsolePaths';

export function usesCommunityConsole(role: UserRole | undefined, path: string): boolean {
  return (role === 'rec_manager' || role === 'prosumer') &&
    (Boolean(accountPagePath(path)) || isCommunityConsolePath(path));
}

export const loadCommunityConsole = () => import("./CommunityConsoleEntry").then(module => module.CommunityConsoleEntry);
