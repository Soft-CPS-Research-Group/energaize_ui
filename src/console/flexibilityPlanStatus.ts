import type { ChosenOffer } from "../api/flexibilitySelection";
import type { CalendarOccurrence } from "./FlexibilityCalendar";

export interface PlanStatus {
  key: "registered" | "scheduled" | "ended" | "attention" | "cancelled" | "superseded";
  label: string;
  detail: string;
  scheduled: boolean;
  window?: { start: string; end: string };
}

const windowIsValid = (start: string | null, end: string | null) =>
  Boolean(start && end && Date.parse(start) < Date.parse(end));

export function flexibilityPlanStatus(
  occurrence: CalendarOccurrence,
  kind: string,
  offers: readonly ChosenOffer[],
  now = Date.now(),
): PlanStatus {
  if (occurrence.status === "cancelled" || occurrence.resolution === "cancelled") {
    return { key: "cancelled", label: "Cancelled", detail: "This occurrence has been cancelled.", scheduled: false };
  }
  if (occurrence.resolution === "superseded") {
    return { key: "superseded", label: "Superseded", detail: "Another request takes priority for this occurrence.", scheduled: false };
  }

  const offer = offers.find(item => item.asset_id === occurrence.asset_id &&
    item.event_id === occurrence.event_id && item.event_revision === occurrence.revision &&
    item.exception_revision === occurrence.exception_revision &&
    !!item.occurrence_at && Date.parse(item.occurrence_at) === Date.parse(occurrence.occurrence_at));
  if (occurrence.resolution === "needs_attention" || occurrence.resolution === "conflict" || (offer && offer.status !== "resolved")) {
    return { key: "attention", label: "Needs attention", detail: "The request is saved. Review its availability window and requirements.", scheduled: false };
  }

  // A selected window describes availability. Only execution evidence tied
  // to this occurrence could establish that the equipment ran or finished.
  const usesSelection = kind === "ev_charger" || kind === "appliance";
  const schedule = usesSelection ? offer : occurrence;
  const hasSchedule = usesSelection
    ? offer?.status === "resolved" && offer.semantics === "availability"
    : occurrence.timing_status === "scheduled";
  const selectedWindow = hasSchedule ? schedule : null;
  const start = selectedWindow?.starts_at;
  const end = selectedWindow?.ends_at;
  if (occurrence.resolution !== "eligible" || !start || !end || !windowIsValid(start, end)) {
    return { key: "registered", label: "Registered", detail: "The request is saved. An availability window is awaiting confirmation.", scheduled: false };
  }

  const window = { start, end };
  if (Date.parse(end) <= now) {
    return { key: "ended", label: "Window ended", detail: "The availability window has ended. Completion is unconfirmed.", scheduled: true, window };
  }
  return { key: "scheduled", label: "Scheduled", detail: "The availability window is set. Equipment execution is unconfirmed.", scheduled: true, window };
}
