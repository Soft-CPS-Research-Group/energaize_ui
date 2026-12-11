import { AI_AVATAR_URL } from "../constants";
import type { Session } from "../types";
import { isTrainingManagerRole } from "./roles";

const REC_MANAGER_AVATAR = "/assets/profiles/rec-manager.webp";

export function defaultProfileAvatar(session: Session | null): string | undefined {
  if (session?.role === "rec_manager" && session.email.trim().toLowerCase() === "rec@energaize.io") {
    return REC_MANAGER_AVATAR;
  }
  return isTrainingManagerRole(session?.role) ? AI_AVATAR_URL : undefined;
}
