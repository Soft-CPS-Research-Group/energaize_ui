import type { UserRole } from '../types';
import { ERMESINDE_DEMO_PATH, isCommunityConsolePath } from '../../config/communityConsolePaths';
export { isCommunityConsolePath, communityConsoleTarget } from '../../config/communityConsolePaths';

export function usesCommunityConsole(role: UserRole | undefined, path: string): boolean {
  if (path.replace(/\/$/, '') === ERMESINDE_DEMO_PATH) return role === 'rec_manager';
  return (role === 'rec_manager' || role === 'prosumer') && isCommunityConsolePath(path);
}

