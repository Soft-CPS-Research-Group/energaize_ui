import { deferredView } from '../components/ui/deferredView';
import type { AccountPagePath } from '../../config/communityConsolePaths';

export const accountPages = {
  '/app/account': deferredView(() => import('../pages/AccountPage').then(module => module.AccountPage)),
  '/app/people': deferredView(() => import('../pages/PeoplePage').then(module => module.PeoplePage)),
  '/app/notifications': deferredView(() => import('../pages/NotificationsPage').then(module => module.NotificationsPage)),
} satisfies Record<AccountPagePath, React.ComponentType>;
