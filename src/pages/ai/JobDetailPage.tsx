import { TimeseriesPlot } from "../../components/charts/TimeseriesPlot";
import { JobProvenance } from "../../components/training/JobProvenance";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  Building2,
  CalendarDays,
  Car,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Download,
  Eye,
  ExternalLink,
  Factory,
  FileText,
  FolderTree,
  Gauge,
  Home,
  Info,
  Leaf,
  Scale,
  Shield,
  Sun,
  type LucideIcon,
  Zap
} from "lucide-react";
import {
  Bar,
  Line,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getExperimentConfig,
  getJobFileLogs,
  getJobInfo,
  getJobProgress,
  getJobResolvedConfig,
  getJobResult,
  getJobStatus,
  listExperimentConfigs
} from "../../api/trainingApi";
import { TRAINING_ENABLED } from "../../api/trainingContext";
import { JOB_PROGRESS_POLL_MS, LOGS_POLL_MS } from "../../constants";
import { useJobLogsPolling } from "../../hooks/useJobLogsPolling";
import { Button } from "../../components/ui/Button";
import { EVChargingLoader } from "../../components/ui/EVChargingLoader";
import { EmptyState } from "../../components/ui/EmptyState";
import { Modal } from "../../components/ui/Modal";
import { StatusPill } from "../../components/ui/StatusPill";
import {
  NetworkArchitectureGraph,
  type NetworkArchitectureRow,
  type NetworkArchitectureStat
} from "../../components/ai/NetworkArchitectureGraph";
import {
  findSimulationDataAvailable,
  findSimulationDataDir,
  findSimulationDataSessionDefault,
  getSimulationDataIndex,
  readSimulationDataFile,
  type SimulationDataSource
} from "../../services/simulationDataService";
import {
  readBackendBundleFileAsBlob,
  readBackendBundleManifest,
  readExampleBundleManifest,
  resolveExampleOnnxAssetUrl
} from "../../services/deployBundleService";
import type {
  JobEmailNotificationAttempt,
  KpiEntry,
  KpiImprovementTone,
  KpiMatrixRow,
  SimulationSeries,
  SimulationSeriesPoint,
  SimulationTreeNode
} from "../../types";
import { extractKpis } from "../../utils/jobResult";
import { formatHostName } from "../../utils/hostDisplay";
import { isCompletedForResults, resolveDisplayJobStatus } from "../../utils/jobStatus";
import {
  formatKpiFamilyLabel,
  formatKpiReferenceLabel,
  groupRowsByFamilySubfamily,
  groupScopedKpis,
  isKpiGroupUsed,
  sortKpiFamilies,
  pickPrimaryValueForGroup,
  resolveKpiReferenceSource,
  scoreKpiGroupTone,
  type KpiFamily,
  type KpiLevel,
  type KpiReferenceSource
} from "../../utils/kpiMetadata";
import {
  formatKpiScorecardValue,
  KPI_COST_CONTEXT,
  resolveKpiScorecardSignal,
  resolveKpiScorecardSections,
  resolveKpiScorecardSignals,
  type KpiScorecardSignal
} from "../../utils/kpiScorecard";
import { resolveMlflowRunUrl } from "../../utils/mlflow";
import {
  buildSimulationTree,
  extractKpisFromSimulationData,
  extractChargerStateSamples,
  filterFileRefsByEpisode,
  filterFilesToLatestEpisode,
  flattenTreeNodes,
  latestEpisode,
  listEpisodes,
  loadSimulationCsv,
  parseSimulationDataFile
} from "../../utils/simulationData";
import {
  deriveChargerActivityOverlay,
  type ChargerStateSample,
  type ChargerTransitionEvent
} from "../../utils/chargerActivity";
import {
  buildChartRowsWithGranularity,
  inferSeriesResolutionMs,
  resolveAvailableGranularityOptions,
  resolveAxisTickStepMs,
  resolveMinimumGranularityMs,
  type GranularityMs,
  type TimeseriesChartRow,
  type TimeseriesPreset
} from "../../utils/timeseriesGranularity";
import { formatDateTime, formatDurationSeconds } from "../../utils/time";
import { unionTimingLabel } from "../../utils/unionTiming";
import { parseOnnxGraph, type OnnxGraphSummary, type OnnxNodeSummary } from "../../utils/onnxGraph";
import { DayPicker } from "react-day-picker";

const DETAIL_TABS = ["overview", "timeseries", "kpis", "deploy"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];
const TERMINAL_STATUSES = new Set(["finished", "completed", "failed", "canceled", "cancelled", "stopped"]);
const JOB_STATUS_POLL_MS = 5000;
type TimePreset = TimeseriesPreset;
type CustomRangeSource = "zoom" | "picker" | null;

interface ZoomHistoryEntry {
  useCustomRange: boolean;
  customRangeSource: CustomRangeSource;
  customFrom: string;
  customTo: string;
  timePreset: TimePreset;
  windowStartMs: number | null;
}

interface TimeseriesBundle {
  fileRef: string;
  title: string;
  series: SimulationSeries[];
  chargerActivity?: {
    samples: ChargerStateSample[];
  };
}

interface ChartMouseState {
  activeLabel?: unknown;
  activePayload?: Array<{ payload?: { epochMs?: unknown } }>;
  xValue?: unknown;
  chartX?: unknown;
  offset?: { left?: unknown; width?: unknown };
  activeCoordinate?: { x?: unknown };
  xAxisMap?: Record<
    string,
    {
      domain?: unknown;
      range?: unknown;
      scale?: { invert?: (value: number) => number };
    }
  >;
}

interface ScopedKpiRow {
  key: string;
  label: string;
  unit?: string;
  value: number | null;
  breakdown: Array<{ entity: string; value: number }>;
}

interface DeployManifestData {
  content: string;
  relativePath: string;
  source: "mock" | "backend";
  backendBasePrefix: string;
  manifest: Record<string, unknown> | null;
}

interface DeployArtifactRow {
  agentIndex: number | null;
  buildingKey: string | null;
  format: string | null;
  path: string;
  observationDimension: number | null;
  actionDimension: number | null;
  actionNames: string[];
  onnxUrl: string | null;
}

interface DeployManifestContract {
  observations: string[];
  actions: string[];
  rewardName: string | null;
  rewardParamCount: number;
  wrapperRewardEnabled: boolean | null;
}

const KPI_FAMILY_ICONS: Record<KpiFamily, LucideIcon> = {
  cost: CircleDollarSign,
  energy_grid: Zap,
  emissions: Leaf,
  solar_self_consumption: Sun,
  ev: Car,
  battery: BatteryCharging,
  electrical_service_phase: Activity,
  equity: Scale,
  comfort_resilience: Shield,
  other: FolderTree
};

function resolveFamilyIcon(family: KpiFamily): LucideIcon {
  return KPI_FAMILY_ICONS[family] || FolderTree;
}

function formatToneLabel(
  tone: "better" | "worse" | "neutral" | "unknown",
  options?: { hideUnknown?: boolean }
): string | null {
  if (tone === "better") return "Better";
  if (tone === "worse") return "Worse";
  if (tone === "neutral") return "Neutral";
  return options?.hideUnknown ? null : "Unknown";
}

const CHART_COLORS = ["#1db97f", "#4f8cff", "#f4a340", "#ea5a5a", "#9e7bff", "#00bcd4"];
const TIMESERIES_CHART_HEIGHT = 258;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TIME_PRESET_MS: Record<Exclude<TimePreset, "all">, number> = {
  "1h": HOUR_MS,
  "6h": 6 * HOUR_MS,
  "24h": DAY_MS,
  "7d": 7 * DAY_MS,
  "30d": 30 * DAY_MS
};

function isValidTab(value: string | null): value is DetailTab {
  return Boolean(value) && DETAIL_TABS.includes(value as DetailTab);
}

function resolveBackTarget(fromParam: string | null): string {
  if (!fromParam) return "/app/ai/jobs";
  if (fromParam.startsWith("?")) return `/app/ai/jobs${fromParam}`;
  return `/app/ai/jobs?${fromParam}`;
}

function pickUpdatedAt(
  progress: Record<string, unknown> | undefined,
  info: Record<string, unknown> | undefined
): string | number | null {
  if (progress) {
    const fromProgress = progress.updated_at || progress.timestamp || progress.last_update;
    if (typeof fromProgress === "string" || typeof fromProgress === "number") {
      return fromProgress;
    }
  }

  if (info) {
    const fromInfo = info.updated_at || info.last_update || info.finished_at || info.created_at;
    if (typeof fromInfo === "string" || typeof fromInfo === "number") {
      return fromInfo;
    }
  }

  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    return asRecord(parsed);
  } catch {
    return null;
  }
}

function readStringValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readNumberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readNumberArrayValue(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map(readNumberValue).filter((item): item is number => item !== null);
}

function readStringArrayValue(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(readStringValue).filter((item): item is string => Boolean(item));
}

function normalizeEmailNotificationAttempt(value: unknown): JobEmailNotificationAttempt | null {
  const record = asRecord(value);
  if (!record) return null;
  const recipients = Array.isArray(record.recipients)
    ? record.recipients.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  return {
    ...record,
    recipients
  } as JobEmailNotificationAttempt;
}

function readEmailNotificationHistory(info: unknown): JobEmailNotificationAttempt[] {
  const record = asRecord(info);
  const rawHistory = Array.isArray(record?.email_notifications) ? record.email_notifications : [];
  const history = rawHistory
    .map((entry) => normalizeEmailNotificationAttempt(entry))
    .filter((entry): entry is JobEmailNotificationAttempt => Boolean(entry));

  const last = normalizeEmailNotificationAttempt(record?.last_email_notification);
  if (last && history.length === 0) return [last];
  return history;
}

function emailRecipientsLabel(entry: JobEmailNotificationAttempt | null): string {
  const recipients = entry?.recipients || [];
  if (recipients.length === 0) return "No recipient";
  return recipients.join(", ");
}

function emailOutcomeLabel(entry: JobEmailNotificationAttempt | null): string {
  if (!entry) return "-";
  if (entry.outcome === "published" || entry.published) return "Queued";
  if (entry.outcome === "failed") return "Failed";
  if (entry.reason === "no_recipient") return "No recipient";
  return entry.outcome || entry.reason || "Skipped";
}

function emailOutcomeClass(entry: JobEmailNotificationAttempt | null): string {
  if (!entry) return "";
  if (entry.outcome === "published" || entry.published) return "is-published";
  if (entry.outcome === "failed") return "is-failed";
  return "is-skipped";
}

function readBooleanValue(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return null;
}

function formatDimensionValue(value: number | null | undefined, singular: string, plural: string = `${singular}s`): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return `${value.toLocaleString("en-US")} ${value === 1 ? singular : plural}`;
}

function formatDimensionRange(values: number[], singular: string, plural: string = `${singular}s`): string | null {
  const valid = values.filter((value) => Number.isFinite(value));
  if (valid.length === 0) return null;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  if (min === max) return formatDimensionValue(min, singular, plural);
  return `${min.toLocaleString("en-US")}-${max.toLocaleString("en-US")} ${plural}`;
}

function compactFeatureName(value: string): string {
  return value
    .replace(/^connected_electric_vehicle_at_charger_/, "ev@")
    .replace(/^incoming_electric_vehicle_at_charger_/, "incoming ev@")
    .replace(/^electric_vehicle_charger_/, "charger ")
    .replace(/^electric_vehicle_storage_/, "ev storage ")
    .replace(/_predicted_/g, " t+")
    .replace(/_/g, " ");
}

function shortNodeName(node: OnnxNodeSummary): string {
  if (node.name.trim()) return node.name.trim().split("/").filter(Boolean).pop() || node.name.trim();
  return node.outputs[0] || node.opType;
}

function visualOnnxLayers(graph: OnnxGraphSummary | undefined): NetworkArchitectureRow["layers"] {
  if (!graph) return [];
  const meaningful = graph.nodes.filter((node) => {
    if (node.opType === "Constant" || node.opType === "Identity" || node.opType === "Shape") return false;
    return true;
  });
  const nodes = meaningful.length > 0 ? meaningful : graph.nodes;
  return nodes.slice(0, 14).map((node, index) => ({
    label: node.opType || `Node ${index + 1}`,
    size: node.inferredSize,
    detail: shortNodeName(node)
  }));
}

function topOperatorLabel(graph: OnnxGraphSummary | undefined): string {
  if (!graph || graph.operatorCounts.length === 0) return "-";
  return graph.operatorCounts
    .slice(0, 4)
    .map((entry) => `${entry.opType} x${entry.count}`)
    .join(", ");
}

function readAgentStringArray(value: unknown, agentIndex: number | null): string[] {
  if (agentIndex === null) return [];
  if (Array.isArray(value)) return readStringArrayValue(value[agentIndex]);
  const record = asRecord(value);
  return readStringArrayValue(record?.[String(agentIndex)]);
}

function readStringFrom(source: Record<string, unknown> | null, keys: string[]): string | null {
  if (!source) return null;
  for (const key of keys) {
    const value = readStringValue(source[key]);
    if (value) return value;
  }
  return null;
}

function readNumberFrom(source: Record<string, unknown> | null, keys: string[]): number | null {
  if (!source) return null;
  for (const key of keys) {
    const value = readNumberValue(source[key]);
    if (value !== null) return value;
  }
  return null;
}

function readDateLikeFrom(source: Record<string, unknown> | null, keys: string[]): string | number | null {
  if (!source) return null;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return null;
}

function resolveConfigLabel(configPath: string | null | undefined): string {
  if (!configPath) return "-";
  const normalized = configPath.split(/[\\/]/).filter(Boolean);
  return normalized[normalized.length - 1] || configPath;
}

function isGpuLikePartition(partition: string | null | undefined): boolean {
  if (!partition) return false;
  const key = partition.toLowerCase();
  return key.includes("gpu") || key.includes("a100") || key.includes("h100");
}

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  if (Math.abs(value) >= 1000) return value.toFixed(2);
  return value.toFixed(4);
}

function formatStorageBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return "-";
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const precision = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(precision)} ${units[unitIndex]}`;
}

function formatStorageCategory(value: { bytes?: number; file_count?: number } | undefined): string {
  if (!value) return "0 B (0 files)";
  const files = Math.max(0, Math.round(value.file_count || 0));
  return `${formatStorageBytes(value.bytes)} (${files} ${files === 1 ? "file" : "files"})`;
}

function formatYAxisTick(value: number): string {
  if (!Number.isFinite(value)) return "-";
  if (Math.abs(value) < 1e-9) return "0";
  const abs = Math.abs(value);
  if (abs >= 100) return Math.round(value).toLocaleString();
  if (abs >= 10) return value.toFixed(0);
  if (abs >= 1) return value.toFixed(1).replace(/\.0$/, "");
  if (abs >= 0.1) return value.toFixed(2);
  return value.toFixed(3);
}

function parseDateTimeLocal(input: string): number | null {
  if (!input) return null;
  const parsed = Date.parse(input);
  return Number.isNaN(parsed) ? null : parsed;
}

function toDateTimeLocal(epochMs: number | null): string {
  if (!epochMs) return "";
  const date = new Date(epochMs);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatIsoDay(date: Date): string {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
    .toISOString()
    .slice(0, 10);
}

function extractTimePart(local: string, fallback = "00:00"): string {
  const epoch = parseDateTimeLocal(local);
  if (epoch === null) return fallback;
  const date = new Date(epoch);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function applyDateAndTime(date: Date, time: string): string {
  const [hoursPart, minutesPart] = time.split(":");
  const hours = Number(hoursPart);
  const minutes = Number(minutesPart);
  const next = new Date(date);
  next.setHours(Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return toDateTimeLocal(next.getTime());
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function formatPickerDay(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function resolveFileTitle(relativePath: string): string {
  const fileName = relativePath.split("/").pop() || relativePath;
  const base = fileName
    .replace(/(?:_part\d+)?\.(csv|parquet)$/i, "")
    .replace(/^exported_data_/i, "")
    .replace(/_ep\d+$/i, "")
    .replaceAll("_", " ");
  return base.replace(/\b\w/g, (chunk) => chunk.toUpperCase());
}

function rankMetric(metric: string): number {
  const key = metric.toLowerCase();
  if (key.includes("net electricity consumption")) return 0;
  if (key.includes("self consumption")) return 1;
  if (
    key.includes("non_shiftable") ||
    key.includes("non-shiftable") ||
    key.includes("non shiftable") ||
    key.includes("nonshiftable")
  ) {
    return 2;
  }
  if (key.includes("production")) return 3;
  if (key.includes("import")) return 4;
  if (key.includes("export")) return 5;
  if (key.includes("price") || key.includes("cost")) return 6;
  if (key.includes("soc")) return 7;
  if (key.includes("charge")) return 8;
  return 20;
}

function isPriceSeries(entry: SimulationSeries): boolean {
  const probe = `${entry.metric} ${entry.unit || ""}`.toLowerCase();
  return (
    probe.includes("price") ||
    probe.includes("tariff") ||
    probe.includes("cost") ||
    probe.includes("eur") ||
    probe.includes("€/") ||
    probe.includes("$")
  );
}

function isSocSeries(entry: Pick<SimulationSeries, "id" | "metric" | "unit">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return (
    probe.includes("soc") ||
    probe.includes("state_of_charge") ||
    probe.includes("state of charge") ||
    probe.includes("estimated_soc") ||
    probe.includes("required_soc")
  );
}

function shouldRenderAsLine(entry: SimulationSeries): boolean {
  return isPriceSeries(entry) || isSocSeries(entry);
}

function isChargerFileRef(fileRef: string): boolean {
  return parseSimulationDataFile(fileRef).kind === "charger";
}

function isElectricVehicleFileRef(fileRef: string): boolean {
  return parseSimulationDataFile(fileRef).kind === "electric_vehicle";
}

function isChargerConsumptionSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("charger") && probe.includes("consumption") && !probe.includes("net");
}

function isChargerProductionSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("charger") && probe.includes("production") && !probe.includes("net");
}

function isChargerNetSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("charger_net");
}

function isChargerStateSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return (
    probe.includes("ev charger state") ||
    (probe.includes("charger") && probe.includes("state"))
  );
}

function buildChargerSamplesFromStateSeries(
  stateSeries: SimulationSeries | undefined
): ChargerStateSample[] {
  if (!stateSeries) return [];
  return stateSeries.points
    .filter((point) => Number.isFinite(point.value) && typeof point.epochMs === "number")
    .map((point) => {
      let chargerState: 0 | 1 | 2 = 0;
      const rounded = Math.round(point.value);
      if (rounded === 1 || rounded === 2) chargerState = rounded;
      return {
        timestamp: point.timestamp,
        epochMs: point.epochMs as number,
        chargerState,
        incomingEvName: null,
        evName: null
      } satisfies ChargerStateSample;
    });
}

function isChargingActionSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("charging action") || probe.includes("charging_action");
}

function isBatteryCapacitySeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("battery capacity") || probe.includes("battery_capacity");
}

function mergeChargerNetSeries(fileRef: string, series: SimulationSeries[]): SimulationSeries[] {
  if (!isChargerFileRef(fileRef) || series.length < 2) return series;

  const consumption = series.find((entry) => isChargerConsumptionSeries(entry));
  const production = series.find((entry) => isChargerProductionSeries(entry));
  if (!consumption || !production) return series;

  type ChargerNetAccumulator = {
    timestamp: string;
    epochMs: number | null;
    consumption: number;
    production: number;
  };

  const pointsMap = new Map<string, ChargerNetAccumulator>();
  const pointKey = (point: SimulationSeriesPoint): string =>
    typeof point.epochMs === "number" ? `e:${point.epochMs}` : `t:${point.timestamp}`;
  const ensureAcc = (point: SimulationSeriesPoint): ChargerNetAccumulator => {
    const key = pointKey(point);
    const existing = pointsMap.get(key);
    if (existing) return existing;
    const created: ChargerNetAccumulator = {
      timestamp: point.timestamp,
      epochMs: point.epochMs,
      consumption: 0,
      production: 0
    };
    pointsMap.set(key, created);
    return created;
  };

  consumption.points.forEach((point) => {
    if (!Number.isFinite(point.value)) return;
    const acc = ensureAcc(point);
    // Requirement: treat -1 in charger consumption as 0 before net calculation.
    acc.consumption = Math.abs(point.value + 1) < 1e-9 ? 0 : point.value;
  });
  production.points.forEach((point) => {
    if (!Number.isFinite(point.value)) return;
    const acc = ensureAcc(point);
    // Requirement: treat -1 in charger production as 0 before net calculation.
    acc.production = Math.abs(point.value + 1) < 1e-9 ? 0 : point.value;
  });

  const mergedPoints = Array.from(pointsMap.values())
    .map((item) => ({
      timestamp: item.timestamp,
      epochMs: item.epochMs,
      value: item.consumption - item.production
    }))
    .sort((left, right) => {
      const leftEpoch = typeof left.epochMs === "number" ? left.epochMs : Number.POSITIVE_INFINITY;
      const rightEpoch = typeof right.epochMs === "number" ? right.epochMs : Number.POSITIVE_INFINITY;
      if (leftEpoch !== rightEpoch) return leftEpoch - rightEpoch;
      return left.timestamp.localeCompare(right.timestamp);
    });

  if (mergedPoints.length < 2) return series;

  const netSeries: SimulationSeries = {
    id: `${fileRef}::charger_net`,
    fileRef,
    metric: "charger_net",
    unit: consumption.unit || production.unit,
    points: mergedPoints
  };

  const filtered = series.filter((entry) => entry.id !== consumption.id && entry.id !== production.id);
  return [...filtered, netSeries];
}

function breakLineGaps(
  rows: TimeseriesChartRow[],
  lineSeriesIds: string[],
  _granularityMs: number
): TimeseriesChartRow[] {
  if (rows.length === 0 || lineSeriesIds.length === 0) return rows;

  // Ensure line-series holes are explicit nulls without creating synthetic timestamps
  // that could alter unrelated series.
  return rows.map((row) => {
    let changed = false;
    const next: TimeseriesChartRow = { ...row };
    lineSeriesIds.forEach((seriesId) => {
      if (next[seriesId] === undefined) {
        next[seriesId] = null;
        changed = true;
      }
    });
    return changed ? next : row;
  });
}

function isPredictedPriceSeries(entry: SimulationSeries): boolean {
  if (!isPriceSeries(entry)) return false;
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return (
    probe.includes("predict") ||
    probe.includes("forecast") ||
    probe.includes("future") ||
    probe.includes("expected")
  );
}

function isConsumptionSeries(entry: SimulationSeries): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("consumption");
}

function isNetElectricityConsumptionSeries(entry: SimulationSeries): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("net electricity consumption");
}

function isSelfConsumptionSeries(entry: SimulationSeries): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return probe.includes("self consumption");
}

function isNonShiftableSeries(entry: SimulationSeries): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return (
    probe.includes("non_shiftable") ||
    probe.includes("non-shiftable") ||
    probe.includes("non shiftable") ||
    probe.includes("nonshiftable")
  );
}

function isCommunityFileRef(fileRef: string): boolean {
  return parseSimulationDataFile(fileRef).kind === "community";
}

function isPrimaryEntityFileRef(fileRef: string): boolean {
  const { kind, episode, fileName } = parseSimulationDataFile(fileRef);
  return Boolean(episode && /^exported_data_/i.test(fileName) &&
    (kind === "building" || kind === "electric_vehicle" || kind === "unknown"));
}

function isEvSocSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return (
    isSocSeries(entry) &&
    (probe.includes("ev") || probe.includes("electric_vehicle") || probe.includes("vehicle"))
  );
}

function isMainEvSocSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  return isEvSocSeries(entry) && !isRequiredSocSeries(entry) && !isEstimatedSocSeries(entry);
}

function isPercentLikeSocSeries(entry: Pick<SimulationSeries, "metric" | "unit">): boolean {
  const metricKey = entry.metric.toLowerCase();
  const unitKey = (entry.unit || "").toLowerCase();
  return (
    unitKey.includes("%") ||
    unitKey.includes("percent") ||
    metricKey.includes("%") ||
    metricKey.includes("pct") ||
    metricKey.includes("percent")
  );
}

function keepPreferredEvSocSeries(series: SimulationSeries[]): SimulationSeries[] {
  const mainEvSoc = series.filter((entry) => isMainEvSocSeries(entry));
  if (mainEvSoc.length <= 1) return series;

  const preferred =
    mainEvSoc.find((entry) => isPercentLikeSocSeries(entry)) ||
    mainEvSoc.find((entry) => !entry.metric.toLowerCase().includes("kwh")) ||
    mainEvSoc[0];

  return series.filter((entry) => !isMainEvSocSeries(entry) || entry.id === preferred.id);
}

function isRequiredSocSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return isSocSeries(entry) && probe.includes("required");
}

function isEstimatedSocSeries(entry: Pick<SimulationSeries, "id" | "metric">): boolean {
  const probe = `${entry.metric} ${entry.id}`.toLowerCase();
  return isSocSeries(entry) && probe.includes("estimated");
}

function sanitizeSeriesForChart(series: SimulationSeries[]): SimulationSeries[] {
  return series.map((entry) => {
    let points = entry.points;
    let changed = false;

    if (isRequiredSocSeries(entry) || isEstimatedSocSeries(entry)) {
      const filteredPoints = points.filter((point) => Number.isFinite(point.value) && point.value > 0);
      if (filteredPoints.length !== points.length) {
        points = filteredPoints;
        changed = true;
      }
    }

    if (isSocSeries(entry)) {
      const finiteValues = points
        .map((point) => point.value)
        .filter((value) => Number.isFinite(value));
      if (finiteValues.length > 0) {
        const maxValue = Math.max(...finiteValues);
        const minValue = Math.min(...finiteValues);
        // Normalize fractional SoC (0..1) to percentage scale (0..100).
        if (maxValue <= 1.000001 && minValue >= 0) {
          points = points.map((point) => ({ ...point, value: point.value * 100 }));
          changed = true;
        }
      }
    }

    if (!changed) return entry;
    return {
      ...entry,
      points
    };
  });
}

function buildYAxisTicks(domain: [number, number] | null): number[] | undefined {
  if (!domain) return undefined;
  let [rawMin, rawMax] = domain;
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) return undefined;
  let min = Math.min(rawMin, rawMax, 0);
  let max = Math.max(rawMin, rawMax, 0);
  if (Math.abs(max - min) < 1e-9) {
    min -= 1;
    max += 1;
  }

  const span = Math.max(max - min, 1e-9);
  const targetTickCount = 7;
  const roughStep = span / (targetTickCount - 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  const candidates = [1, 2, 2.5, 5, 10];
  let best = candidates[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const distance = Math.abs(normalized - candidate);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  let step = best * magnitude;
  if (!Number.isFinite(step) || step <= 0) step = 1;
  // Keep a readable number of Y ticks.
  while (span / step > 8) step *= 2;

  const ticks = new Set<number>();
  ticks.add(Number(min.toFixed(8)));
  ticks.add(Number(max.toFixed(8)));
  if (min <= 0 && max >= 0) ticks.add(0);

  if (min < 0) {
    for (let value = -step; value >= min; value -= step) {
      ticks.add(Number(value.toFixed(8)));
      if (ticks.size > 20) break;
    }
  }

  if (max > 0) {
    for (let value = 0; value <= max; value += step) {
      ticks.add(Number(value.toFixed(8)));
      if (ticks.size > 20) break;
    }
  }

  return Array.from(ticks).sort((a, b) => a - b);
}

function resolveActiveEpoch(state: ChartMouseState | undefined): number | null {
  if (!state) return null;
  if (typeof state.activeLabel === "number") return state.activeLabel;
  if (typeof state.xValue === "number") return state.xValue;
  const fromPayload = state.activePayload?.[0]?.payload?.epochMs;
  if (typeof fromPayload === "number") return fromPayload;

  if (typeof state.chartX === "number" && state.xAxisMap) {
    const firstAxis = Object.values(state.xAxisMap)[0];
    if (firstAxis) {
      if (firstAxis.scale?.invert) {
        const inverted = firstAxis.scale.invert(state.chartX);
        if (Number.isFinite(inverted)) return inverted;
      }

      if (Array.isArray(firstAxis.range) && Array.isArray(firstAxis.domain)) {
        const [rangeStart, rangeEnd] = firstAxis.range;
        const [domainStart, domainEnd] = firstAxis.domain;
        if (
          typeof rangeStart === "number" &&
          typeof rangeEnd === "number" &&
          typeof domainStart === "number" &&
          typeof domainEnd === "number" &&
          rangeEnd !== rangeStart
        ) {
          const clampedX = Math.min(Math.max(state.chartX, rangeStart), rangeEnd);
          const ratio = (clampedX - rangeStart) / (rangeEnd - rangeStart);
          return domainStart + ratio * (domainEnd - domainStart);
        }
      }
    }
  }

  return null;
}

function alignToBoundary(epochMs: number, stepMs: number): number {
  const date = new Date(epochMs);
  if (stepMs >= DAY_MS) {
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (stepMs % HOUR_MS === 0) {
    const hoursStep = Math.max(1, Math.round(stepMs / HOUR_MS));
    const hour = date.getHours();
    const alignedHour = hour - (hour % hoursStep);
    date.setHours(alignedHour, 0, 0, 0);
    return date.getTime();
  }

  const minutesStep = Math.max(1, Math.round(stepMs / (60 * 1000)));
  const minutes = date.getMinutes();
  const alignedMinutes = minutes - (minutes % minutesStep);
  date.setSeconds(0, 0);
  date.setMinutes(alignedMinutes);
  return date.getTime();
}

function alignPresetWindowStart(epochMs: number, preset: TimePreset): number {
  if (preset === "all") return epochMs;
  const date = new Date(epochMs);

  if (preset === "24h" || preset === "7d" || preset === "30d") {
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }

  if (preset === "6h") {
    date.setMinutes(0, 0, 0);
    const currentHour = date.getHours();
    const alignedHour = currentHour - (currentHour % 6);
    date.setHours(alignedHour, 0, 0, 0);
    return date.getTime();
  }

  date.setMinutes(0, 0, 0);
  return date.getTime();
}

function buildAxisTicks(
  startEpoch: number | null,
  endEpoch: number | null,
  stepMs: number
): number[] {
  if (startEpoch === null || endEpoch === null || endEpoch <= startEpoch) return [];
  const ticks: number[] = [];
  let cursor = alignToBoundary(startEpoch, stepMs);
  if (cursor < startEpoch) cursor += stepMs;

  while (cursor <= endEpoch) {
    ticks.push(cursor);
    cursor += stepMs;
  }

  if (ticks.length === 0 || ticks[0] !== startEpoch) ticks.unshift(startEpoch);
  if (ticks[ticks.length - 1] !== endEpoch) ticks.push(endEpoch);
  return ticks;
}

function formatAxisTick(epoch: number, stepMs: number, firstTickEpoch?: number): string {
  const date = new Date(epoch);
  if (stepMs >= DAY_MS) {
    return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
  }

  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const isDayStart = date.getHours() === 0 && date.getMinutes() === 0;
  const isFirstTick = typeof firstTickEpoch === "number" && epoch === firstTickEpoch;
  if (isDayStart || isFirstTick) {
    const day = date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
    return `${day} ${time}`;
  }
  return time;
}

function formatRangeSummary(startEpoch: number | null, endEpoch: number | null): string {
  if (startEpoch === null || endEpoch === null) return "Full range";
  const start = new Date(startEpoch).toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const end = new Date(endEpoch).toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  return `${start} → ${end}`;
}

function parseTimeInput(raw: string): string | null {
  const value = raw.trim();
  if (value === "") return null;

  const colonMatch = value.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (colonMatch) {
    const hours = Number(colonMatch[1]);
    const minutes = Number(colonMatch[2]);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    }
    return null;
  }

  const compactMatch = value.match(/^(\d{3,4})$/);
  if (compactMatch) {
    const digits = compactMatch[1].padStart(4, "0");
    const hours = Number(digits.slice(0, 2));
    const minutes = Number(digits.slice(2, 4));
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
    }
  }

  return null;
}

function offsetTimeValue(time: string, minutesDelta: number): string {
  const parsed = parseTimeInput(time);
  const baseline = parsed || "00:00";
  const [hoursPart, minutesPart] = baseline.split(":");
  const initialMinutes = Number(hoursPart) * 60 + Number(minutesPart);
  const next = ((initialMinutes + minutesDelta) % (24 * 60) + 24 * 60) % (24 * 60);
  const hours = Math.floor(next / 60);
  const minutes = next % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function resolveInclusiveCustomEnd(startEpoch: number | null, endEpoch: number | null): number | null {
  if (startEpoch === null || endEpoch === null) return endEpoch;
  if (endEpoch <= startEpoch) return endEpoch;
  const endDate = new Date(endEpoch);
  const isMidnight = endDate.getHours() === 0 && endDate.getMinutes() === 0;
  if (!isMidnight) return endEpoch;
  return endEpoch + DAY_MS;
}

function listNodeChildren(node: SimulationTreeNode): SimulationTreeNode[] {
  if (!node.children || node.children.length === 0) return [];
  return node.children;
}

interface KpiEntityScope {
  id: string;
  label: string;
  group: "community" | "building" | "other";
  entityKeys: string[];
}

function normalizeEntityToken(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function canonicalSiteKey(raw: string): string | null {
  const normalized = normalizeEntityToken(raw);
  if (!normalized || normalized === "building") return null;

  if (normalized === "hq" || normalized === "boavista") return "hq";
  if (["sm", "sao_mamede", "sao_mamed", "saomamede", "sao_mamede_inference"].includes(normalized)) {
    return "sao_mamede";
  }

  const compact = normalized.replaceAll("_", "");
  if (/^rh\d+$/.test(compact)) {
    const digits = compact.replace(/^rh/, "");
    return `r_h_${digits.padStart(2, "0")}`;
  }

  if (/^\d+$/.test(normalized)) {
    return String(Number(normalized));
  }

  return normalized;
}

function parseKpiEntityBuildingKey(entity: string): string | null {
  const normalized = normalizeEntityToken(entity);
  if (!normalized) return null;

  if (normalized.startsWith("building_")) {
    return canonicalSiteKey(normalized.replace(/^building_+/, ""));
  }

  if (/^\d+$/.test(normalized)) {
    return canonicalSiteKey(normalized);
  }

  if (
    normalized === "hq" ||
    normalized === "boavista" ||
    ["sm", "sao_mamede", "sao_mamed", "saomamede", "sao_mamede_inference"].includes(normalized) ||
    /^r?_?h_?\d+$/i.test(normalized)
  ) {
    return canonicalSiteKey(normalized);
  }

  return null;
}

function parseTreeNodeBuildingKey(node: SimulationTreeNode): string | null {
  if (node.kind !== "building") return null;
  const matchFromId = node.id.match(/^building:(.+)$/i);
  if (matchFromId) {
    const fromId = canonicalSiteKey(matchFromId[1]);
    if (fromId) return fromId;
  }
  return canonicalSiteKey(node.label);
}

function formatKpiBuildingScopeLabel(siteKey: string): string {
  if (/^\d+$/.test(siteKey)) {
    return `Building ${Number(siteKey)}`;
  }
  if (siteKey === "hq") return "Boavista (HQ)";
  if (siteKey === "sao_mamede") return "Sao Mamede";

  const rhMatch = siteKey.match(/^r_h_(\d+)$/);
  if (rhMatch) {
    return `R-H-${rhMatch[1]!.padStart(2, "0")}`;
  }

  return siteKey
    .split("_")
    .filter(Boolean)
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(" ");
}

function readAgentIndex(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.round(parsed);
  }
  return null;
}

function inferBuildingFromAgentConfig(config: Record<string, unknown> | null): number | null {
  if (!config) return null;
  const chargerRecord = asRecord(config.chargers);
  if (chargerRecord) {
    for (const chargerName of Object.keys(chargerRecord)) {
      const match = chargerName.match(/charger_(\d+)_/i);
      if (match) {
        const parsed = Number(match[1]);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }

  const actionOrder = Array.isArray(config.action_order) ? config.action_order : [];
  for (const item of actionOrder) {
    if (typeof item !== "string") continue;
    const match = item.match(/charger_(\d+)_/i);
    if (!match) continue;
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed)) return parsed;
  }

  return null;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(objectUrl);
}

function isCommunityEntity(entity: string): boolean {
  return /(community|overall|global|rec|microgrid|district)/i.test(entity);
}

function nodeIcon(kind: SimulationTreeNode["kind"]): JSX.Element {
  if (kind === "community") return <Factory size={14} />;
  if (kind === "building") return <Building2 size={14} />;
  if (kind === "battery") return <BatteryCharging size={14} />;
  if (kind === "charger") return <Gauge size={14} />;
  if (kind === "electric_vehicle") return <Car size={14} />;
  if (kind === "pricing") return <CircleDollarSign size={14} />;
  if (kind === "group") return <FolderTree size={14} />;
  return <ChevronRight size={14} />;
}

interface ManifestSignalGroup {
  id: string;
  title: string;
  summary: string;
  items: string[];
  icon: ReactNode;
}

const OBSERVATION_GROUP_ORDER = ["time", "weather", "grid", "building", "storage", "ev", "deferrable", "other"];
const ACTION_GROUP_ORDER = ["storage", "ev", "deferrable", "other"];

function observationGroupId(value: string): string {
  const normalized = value.toLowerCase();
  if (/(^|_)month$|day_type|(^|_)hour$|time_step|timestamp/.test(normalized)) return "time";
  if (normalized.includes("outdoor") || normalized.includes("temperature") || normalized.includes("humidity")) {
    return "weather";
  }
  if (normalized.includes("irradiance")) return "weather";
  if (normalized.includes("pricing") || normalized.includes("carbon") || normalized.includes("grid")) return "grid";
  if (normalized.includes("net_electricity")) return "grid";
  if (
    normalized.includes("electric_vehicle") ||
    normalized.includes("vehicle") ||
    normalized.includes("charger") ||
    normalized.includes("departure") ||
    normalized.includes("arrival") ||
    normalized.includes("required_soc")
  ) {
    return "ev";
  }
  if (normalized.includes("storage") || normalized.includes("battery") || normalized.endsWith("_soc")) return "storage";
  if (
    normalized.includes("washing") ||
    normalized.includes("dishwasher") ||
    normalized.includes("dryer") ||
    normalized.includes("deferrable")
  ) {
    return "deferrable";
  }
  if (normalized.includes("load") || normalized.includes("solar_generation") || normalized.includes("building")) return "building";
  return "other";
}

function actionGroupId(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("electric_vehicle") || normalized.includes("charger")) return "ev";
  if (normalized.includes("storage") || normalized.includes("battery")) return "storage";
  if (
    normalized.includes("washing") ||
    normalized.includes("dishwasher") ||
    normalized.includes("dryer") ||
    normalized.includes("deferrable")
  ) {
    return "deferrable";
  }
  return "other";
}

function signalGroupMeta(id: string, direction: "observations" | "actions"): Omit<ManifestSignalGroup, "items"> {
  const common: Record<string, Omit<ManifestSignalGroup, "items">> = {
    time: {
      id,
      title: "Time context",
      summary: "Calendar and timestep signals",
      icon: <CalendarDays size={15} />
    },
    weather: {
      id,
      title: "Weather and solar",
      summary: "Outdoor conditions and forecasts",
      icon: <Sun size={15} />
    },
    grid: {
      id,
      title: "Grid and market",
      summary: "Pricing, carbon and net electricity",
      icon: <Zap size={15} />
    },
    building: {
      id,
      title: "Building demand",
      summary: "Load and local generation",
      icon: <Building2 size={15} />
    },
    storage: {
      id,
      title: direction === "actions" ? "Storage control" : "Storage state",
      summary: direction === "actions" ? "Battery dispatch actions" : "Battery and SOC signals",
      icon: <BatteryCharging size={15} />
    },
    ev: {
      id,
      title: direction === "actions" ? "EV charging" : "EV and chargers",
      summary: direction === "actions" ? "Vehicle charging commands" : "Connection, SOC and departure signals",
      icon: <Car size={15} />
    },
    deferrable: {
      id,
      title: direction === "actions" ? "Deferrable loads" : "Flexible appliances",
      summary: direction === "actions" ? "Start/stop load commands" : "Appliance windows and deadlines",
      icon: <Gauge size={15} />
    },
    other: {
      id,
      title: direction === "actions" ? "Other controls" : "Other signals",
      summary: "Manifest fields outside known groups",
      icon: <FileText size={15} />
    }
  };
  return common[id] || common.other;
}

function buildSignalGroups(items: string[], direction: "observations" | "actions"): ManifestSignalGroup[] {
  const order = direction === "observations" ? OBSERVATION_GROUP_ORDER : ACTION_GROUP_ORDER;
  const grouped = new Map<string, string[]>();
  items.forEach((item) => {
    const id = direction === "observations" ? observationGroupId(item) : actionGroupId(item);
    grouped.set(id, [...(grouped.get(id) || []), item]);
  });
  return Array.from(grouped.entries())
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([id, groupItems]) => ({
      ...signalGroupMeta(id, direction),
      items: groupItems
    }));
}

function ManifestSignalPanel({
  title,
  subtitle,
  items,
  direction,
  emptyLabel = "-"
}: {
  title: string;
  subtitle?: string;
  items: string[];
  direction: "observations" | "actions";
  emptyLabel?: string;
}): JSX.Element {
  const groups = buildSignalGroups(items, direction);
  return (
    <article className={`deploy-signal-panel is-${direction}`}>
      <header className="deploy-signal-panel-head">
        <div>
          <h4>{title}</h4>
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
        <strong>{items.length}</strong>
      </header>
      {groups.length > 0 ? (
        <div className="deploy-signal-groups">
          {groups.map((group) => {
            const visible = group.items.slice(0, 5);
            const hidden = group.items.slice(5);
            return (
              <section key={group.id} className={`deploy-signal-group is-${group.id}`}>
                <header>
                  <span className="deploy-signal-icon">{group.icon}</span>
                  <div>
                    <h5>{group.title}</h5>
                    <small>{group.summary}</small>
                  </div>
                  <strong>{group.items.length}</strong>
                </header>
                <ul>
                  {visible.map((item, index) => (
                    <li key={item}>
                      <span>{String(index + 1).padStart(2, "0")}</span>
                      <strong>{compactFeatureName(item)}</strong>
                    </li>
                  ))}
                </ul>
                {hidden.length > 0 ? (
                  <details>
                    <summary>Show {hidden.length} more</summary>
                    <ul>
                      {hidden.map((item, index) => (
                        <li key={item}>
                          <span>{String(index + visible.length + 1).padStart(2, "0")}</span>
                          <strong>{compactFeatureName(item)}</strong>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="jobs-meta">{emptyLabel}</p>
      )}
    </article>
  );
}

function OnnxGraphDetails({
  graph,
  loading,
  error
}: {
  graph: OnnxGraphSummary | undefined;
  loading: boolean;
  error: boolean;
}): JSX.Element {
  if (loading) {
    return (
      <section className="deploy-onnx-details">
        <EVChargingLoader label="Inspecting ONNX graph..." />
      </section>
    );
  }

  if (error) {
    return (
      <section className="deploy-onnx-details">
        <p className="error-text">Could not inspect this ONNX graph.</p>
      </section>
    );
  }

  if (!graph || graph.nodes.length === 0) {
    return (
      <section className="deploy-onnx-details">
        <p className="jobs-meta">No ONNX graph internals available for this model.</p>
      </section>
    );
  }

  return (
    <section className="deploy-onnx-details">
      <header>
        <h4>ONNX internals</h4>
        <small>{graph.nodes.length} operators, {graph.initializers.length} tensors</small>
      </header>
      <div className="deploy-operator-strip">
        {graph.operatorCounts.slice(0, 8).map((entry) => (
          <span key={entry.opType}>
            <strong>{entry.opType}</strong>
            <small>x{entry.count}</small>
          </span>
        ))}
      </div>
      <ol className="deploy-node-list">
        {graph.nodes.slice(0, 18).map((node, index) => (
          <li key={`${node.opType}-${node.name}-${index}`}>
            <span>{index + 1}</span>
            <strong>{node.opType}</strong>
            <small>{shortNodeName(node)}</small>
            {node.inferredSize ? <em>{node.inferredSize.toLocaleString("en-US")}</em> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function TimeseriesTreeNode({
  node,
  communityLabel,
  depth,
  selectedId,
  selectedBuildingIds,
  selectedAssetIds,
  expanded,
  onSelect,
  onToggle
}: {
  node: SimulationTreeNode;
  communityLabel: string;
  depth: number;
  selectedId: string;
  selectedBuildingIds: Set<string>;
  selectedAssetIds: Set<string>;
  expanded: Set<string>;
  onSelect: (id: string, additive: boolean) => void;
  onToggle: (id: string) => void;
}): JSX.Element {
  const children = listNodeChildren(node);
  const hasChildren = children.length > 0;
  const isExpanded = expanded.has(node.id);
  const isOverlay = selectedAssetIds.has(node.id);
  const isComparedBuilding = node.kind === "building" && selectedBuildingIds.has(node.id);
  const isSelected = selectedId === node.id || isOverlay;
  const displayLabel = node.kind === "community" ? communityLabel : node.label;
  const rowClass = [
    "sim-tree-row",
    isSelected ? "is-selected" : "",
    isComparedBuilding ? "is-compared" : "",
    isOverlay ? "is-overlay" : "",
    hasChildren ? "is-group" : "",
    depth === 0 ? "is-root-level" : ""
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <li>
      <div className={rowClass} style={{ paddingLeft: `${depth * 14}px` }}>
        {hasChildren ? (
          <button
            type="button"
            className="sim-tree-toggle"
            onClick={() => onToggle(node.id)}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : (
          <span className="sim-tree-toggle is-spacer" />
        )}
        <button
          type="button"
          className="sim-tree-label"
          onClick={(event) => onSelect(node.id, event.ctrlKey || event.metaKey || event.shiftKey)}
          title={displayLabel}
        >
          <span className="sim-tree-icon">{nodeIcon(node.kind)}</span>
          <span>{displayLabel}</span>
        </button>
      </div>

      {hasChildren && isExpanded ? (
        <ul className="sim-tree-list">
          {children.map((child) => (
            <TimeseriesTreeNode
              key={child.id}
              node={child}
              communityLabel={communityLabel}
              depth={depth + 1}
              selectedId={selectedId}
              selectedBuildingIds={selectedBuildingIds}
              selectedAssetIds={selectedAssetIds}
              expanded={expanded}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function TimeseriesTree({
  root,
  communityLabel,
  helpText,
  isCommunityActive,
  selectedId,
  selectedBuildingIds,
  selectedAssetIds,
  expanded,
  onSelectCommunity,
  onSelect,
  onToggle
}: {
  root: SimulationTreeNode;
  communityLabel: string;
  helpText: string;
  isCommunityActive: boolean;
  selectedId: string;
  selectedBuildingIds: Set<string>;
  selectedAssetIds: Set<string>;
  expanded: Set<string>;
  onSelectCommunity: () => void;
  onSelect: (id: string, additive: boolean) => void;
  onToggle: (id: string) => void;
}): JSX.Element {
  return (
    <aside className="sim-tree-panel panel">
      <header className="sim-tree-head">
        <div className="sim-tree-headline">
          <small>Community</small>
          <button
            type="button"
            className="sim-tree-help"
            aria-label="Community tree help"
          >
            <Info size={14} />
            <span role="tooltip" className="sim-tree-help-tooltip">
              {helpText}
            </span>
          </button>
        </div>
        <button
          type="button"
          className={`sim-tree-context-btn${isCommunityActive ? " is-active" : ""}`}
          onClick={onSelectCommunity}
          title="Show community charts"
        >
          <Home size={14} />
          <span className="sim-tree-context-label">{communityLabel}</span>
        </button>
      </header>
      <ul className="sim-tree-list">
        {listNodeChildren(root).map((child) => (
          <TimeseriesTreeNode
            key={child.id}
            node={child}
            communityLabel={communityLabel}
            depth={0}
            selectedId={selectedId}
            selectedBuildingIds={selectedBuildingIds}
            selectedAssetIds={selectedAssetIds}
            expanded={expanded}
            onSelect={onSelect}
            onToggle={onToggle}
          />
        ))}
      </ul>
    </aside>
  );
}

function TimeInput24({
  value,
  onChange,
  ariaLabel
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
}): JSX.Element {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  function commit(nextRaw: string): void {
    const normalized = parseTimeInput(nextRaw) || parseTimeInput(value) || "00:00";
    setDraft(normalized);
    onChange(normalized);
  }

  return (
    <div className="timeseries-time-picker" role="group" aria-label={ariaLabel}>
      <button
        type="button"
        className="timeseries-time-step"
        onClick={() => {
          const next = offsetTimeValue(draft || value || "00:00", -15);
          setDraft(next);
          onChange(next);
        }}
        title="Minus 15 minutes"
      >
        -15m
      </button>
      <input
        type="text"
        inputMode="numeric"
        className="timeseries-time-text"
        value={draft}
        placeholder="HH:mm"
        aria-label={ariaLabel}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => commit(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(draft);
          }
        }}
      />
      <button
        type="button"
        className="timeseries-time-step"
        onClick={() => {
          const next = offsetTimeValue(draft || value || "00:00", 15);
          setDraft(next);
          onChange(next);
        }}
        title="Plus 15 minutes"
      >
        +15m
      </button>
    </div>
  );
}

function TimeseriesChart({
  title,
  series,
  chargerActivitySamples,
  visibleSeriesIds,
  onToggleSeries,
  rangeStart,
  rangeEnd,
  granularityMs,
  xTicks,
  xTickStepMs,
  onZoomCommit,
  onZoomReset,
  isPrimary,
  isWide
}: {
  title: string;
  series: SimulationSeries[];
  chargerActivitySamples?: ChargerStateSample[];
  visibleSeriesIds: string[];
  onToggleSeries: (seriesId: string) => void;
  rangeStart: number | null;
  rangeEnd: number | null;
  granularityMs: GranularityMs;
  xTicks: number[];
  xTickStepMs: number;
  onZoomCommit: (fromEpoch: number, toEpoch: number) => void;
  onZoomReset: () => void;
  isPrimary?: boolean;
  isWide?: boolean;
}): JSX.Element {
  const chartSeries = useMemo(() => sanitizeSeriesForChart(series), [series]);
  const isChargerChart = useMemo(
    () => chartSeries.some((entry) => isChargerFileRef(entry.fileRef)),
    [chartSeries]
  );
  const rows = useMemo<TimeseriesChartRow[]>(
    () =>
      buildChartRowsWithGranularity(
        chartSeries,
        visibleSeriesIds,
        rangeStart,
        rangeEnd,
        granularityMs
      ),
    [chartSeries, granularityMs, rangeEnd, rangeStart, visibleSeriesIds]
  );
  const lineSeriesIds = useMemo(
    () =>
      chartSeries
        .filter((entry) => visibleSeriesIds.includes(entry.id) && shouldRenderAsLine(entry))
        .map((entry) => entry.id),
    [chartSeries, visibleSeriesIds]
  );
  const chartRows = useMemo(
    () => breakLineGaps(rows, lineSeriesIds, granularityMs),
    [granularityMs, lineSeriesIds, rows]
  );
  const chargerOverlay = useMemo(() => {
    if (!isChargerChart || !chargerActivitySamples || chargerActivitySamples.length === 0) {
      return {
        buckets: [],
        events: [],
        intervals: []
      };
    }

    return deriveChargerActivityOverlay({
      samples: chargerActivitySamples,
      granularityMs,
      rangeStart,
      rangeEnd
    });
  }, [chargerActivitySamples, granularityMs, isChargerChart, rangeEnd, rangeStart]);
  const chargerEventsByEpoch = useMemo(() => {
    const grouped = new Map<number, ChargerTransitionEvent[]>();
    chargerOverlay.events.forEach((event) => {
      const existing = grouped.get(event.epochMs) || [];
      existing.push(event);
      grouped.set(event.epochMs, existing);
    });
    return grouped;
  }, [chargerOverlay.events]);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [zoomDragEpoch, setZoomDragEpoch] = useState<{ start: number; end: number } | null>(null);
  const [zoomOverlayPx, setZoomOverlayPx] = useState<{
    start: number;
    end: number;
    plotLeft: number;
    plotRight: number;
  } | null>(null);

  const colorBySeriesId = useMemo(() => {
    return new Map(
      chartSeries.map((entry, index) => [entry.id, CHART_COLORS[index % CHART_COLORS.length]])
    );
  }, [chartSeries]);

  const visibleSeries = chartSeries.filter((entry) => visibleSeriesIds.includes(entry.id));
  type ChartTooltipPayloadRow = {
    dataKey?: unknown;
    color?: string;
    value?: unknown;
    name?: unknown;
  };
  const unitOrder = useMemo(() => {
    return Array.from(new Set(chartSeries.map((entry) => entry.unit || "value")));
  }, [chartSeries]);
  const primaryUnit = unitOrder[0] || "value";
  const secondaryUnit = unitOrder[1] || null;

  const axisIdForSeries = (entry: SimulationSeries): "left" | "right" => {
    const unit = entry.unit || "value";
    if (secondaryUnit && unit === secondaryUnit) return "right";
    return "left";
  };

  const shouldRenderAsBar = (entry: SimulationSeries): boolean => {
    if (shouldRenderAsLine(entry)) return false;
    if (isChargerChart) return isChargerNetSeries(entry) || isChargingActionSeries(entry);
    return true;
  };

  const computeDomain = (axisSeriesIds: string[]): [number, number] | null => {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    chartRows.forEach((row) => {
      axisSeriesIds.forEach((seriesId) => {
        const value = row[seriesId];
        if (typeof value !== "number" || !Number.isFinite(value)) return;
        min = Math.min(min, value);
        max = Math.max(max, value);
      });
    });

    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    if (min > 0) min = 0;
    if (max < 0) max = 0;
    if (min === max) {
      const delta = Math.abs(min) * 0.05 || 1;
      return [min - delta, max + delta];
    }
    return [min, max];
  };

  const leftDomain = useMemo(
    () =>
      computeDomain(
        chartSeries.filter(
          (entry) => visibleSeriesIds.includes(entry.id) && axisIdForSeries(entry) === "left"
        ).map((entry) => entry.id)
      ),
    [chartRows, chartSeries, secondaryUnit, visibleSeriesIds]
  );
  const rightDomain = useMemo(
    () =>
      secondaryUnit
        ? computeDomain(
            chartSeries.filter(
              (entry) => visibleSeriesIds.includes(entry.id) && axisIdForSeries(entry) === "right"
            ).map((entry) => entry.id)
          )
        : null,
    [chartRows, chartSeries, secondaryUnit, visibleSeriesIds]
  );
  const leftAxisSeries = useMemo(
    () =>
      chartSeries.filter(
        (entry) => visibleSeriesIds.includes(entry.id) && axisIdForSeries(entry) === "left"
      ),
    [chartSeries, secondaryUnit, visibleSeriesIds]
  );
  const rightAxisSeries = useMemo(
    () =>
      chartSeries.filter(
        (entry) => visibleSeriesIds.includes(entry.id) && axisIdForSeries(entry) === "right"
      ),
    [chartSeries, secondaryUnit, visibleSeriesIds]
  );
  const leftSocAxis = leftAxisSeries.length > 0 && leftAxisSeries.every((entry) => isSocSeries(entry));
  const rightSocAxis = rightAxisSeries.length > 0 && rightAxisSeries.every((entry) => isSocSeries(entry));
  const socTicks = [0, 20, 40, 60, 80, 100];
  const leftTicks = useMemo(() => buildYAxisTicks(leftDomain), [leftDomain]);
  const rightTicks = useMemo(() => buildYAxisTicks(rightDomain), [rightDomain]);
  const xDomainPaddingMs = Math.max(5 * 60_000, Math.min(60 * 60_000, Math.round(xTickStepMs * 0.12)));
  const xDomain =
    rangeStart !== null && rangeEnd !== null
      ? [rangeStart - xDomainPaddingMs, rangeEnd + xDomainPaddingMs]
      : (["dataMin", "dataMax"] as const);
  const firstTickEpoch = xTicks.length > 0 ? xTicks[0] : undefined;
  const renderTooltipContent = (state: {
    active?: boolean;
    payload?: ChartTooltipPayloadRow[];
    label?: unknown;
  }): JSX.Element | null => {
    if (!state.active || !state.payload || state.payload.length === 0) return null;

    const labelEpoch =
      typeof state.label === "number" && Number.isFinite(state.label)
        ? state.label
        : Number(state.label);
    const labelText = Number.isFinite(labelEpoch)
      ? new Date(labelEpoch).toLocaleString("en-GB", {
          year: "numeric",
          month: "short",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        })
      : String(state.label ?? "");
    const eventsAtLabel = Number.isFinite(labelEpoch)
      ? chargerEventsByEpoch.get(labelEpoch as number) || []
      : [];

    return (
      <div
        style={{
          border: "1px solid var(--line)",
          borderRadius: 10,
          background: "var(--bg-elev)",
          fontSize: 12,
          padding: "8px 10px",
          minWidth: 170
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{labelText}</div>
        {eventsAtLabel.map((event, index) => (
          <div
            key={`${event.type}-${event.epochMs}-${index}`}
            style={{
              marginBottom: 6,
              fontWeight: 600,
              color: event.type === "connect" ? "#1db97f" : "#ea5a5a"
            }}
          >
            {event.type === "connect"
              ? `Connected: ${event.evName || "-"}`
              : `Disconnected: ${event.evName || "-"}`}
          </div>
        ))}
        {state.payload
          .filter((entry) => {
            const numeric =
              typeof entry.value === "number" ? entry.value : Number(entry.value);
            return Number.isFinite(numeric);
          })
          .map((entry, index) => {
            const key = typeof entry.dataKey === "string" ? entry.dataKey : String(entry.dataKey || "");
            const matched = visibleSeries.find((item) => item.id === key);
            const numeric =
              typeof entry.value === "number" ? entry.value : Number(entry.value);
            return (
              <div
                key={`${key}-${index}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  marginBottom: 2
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      background: entry.color || "var(--text-soft)"
                    }}
                  />
                  <span>{matched?.metric || key}</span>
                </span>
                <strong>{formatNumber(Number.isFinite(numeric) ? numeric : null)}</strong>
              </div>
            );
          })}
      </div>
    );
  };
  const zoomOverlayStyle = useMemo(() => {
    if (!zoomOverlayPx) return null;
    const from = Math.min(zoomOverlayPx.start, zoomOverlayPx.end);
    const to = Math.max(zoomOverlayPx.start, zoomOverlayPx.end);
    const clampedFrom = Math.max(zoomOverlayPx.plotLeft, from);
    const clampedTo = Math.min(zoomOverlayPx.plotRight, to);
    const width = clampedTo - clampedFrom;
    if (width <= 0) return null;
    return {
      left: `${clampedFrom}px`,
      width: `${width}px`
    };
  }, [zoomOverlayPx]);

  const resolveChartX = (state: ChartMouseState | undefined): number | null => {
    if (!state) return null;
    if (typeof state.chartX === "number") return state.chartX;
    if (typeof state.activeCoordinate?.x === "number") return state.activeCoordinate.x;
    return null;
  };

  const resolvePlotBounds = (
    state: ChartMouseState | undefined
  ): { left: number; right: number } | null => {
    if (!state) return null;
    const firstAxis = state.xAxisMap ? Object.values(state.xAxisMap)[0] : null;
    if (firstAxis && Array.isArray(firstAxis.range)) {
      const [rawStart, rawEnd] = firstAxis.range;
      if (typeof rawStart === "number" && typeof rawEnd === "number" && rawStart !== rawEnd) {
        const left = Math.min(rawStart, rawEnd);
        const right = Math.max(rawStart, rawEnd);
        return { left, right };
      }
    }

    const left = typeof state.offset?.left === "number" ? state.offset.left : 0;
    const width =
      typeof state.offset?.width === "number" && state.offset.width > 0
        ? state.offset.width
        : canvasRef.current?.getBoundingClientRect().width || 0;
    if (width <= 0) return null;
    return { left, right: left + width };
  };

  const resolveZoomEpoch = (
    state: ChartMouseState | undefined,
    chartX: number | null
  ): number | null => {
    if (!state) return null;
    const firstAxis = state.xAxisMap ? Object.values(state.xAxisMap)[0] : null;
    if (firstAxis && typeof chartX === "number") {
      if (firstAxis.scale?.invert) {
        const inverted = firstAxis.scale.invert(chartX);
        if (Number.isFinite(inverted)) return inverted;
      }
      if (Array.isArray(firstAxis.range) && Array.isArray(firstAxis.domain)) {
        const [rangeStart, rangeEnd] = firstAxis.range;
        const [domainStart, domainEnd] = firstAxis.domain;
        if (
          typeof rangeStart === "number" &&
          typeof rangeEnd === "number" &&
          typeof domainStart === "number" &&
          typeof domainEnd === "number" &&
          rangeEnd !== rangeStart
        ) {
          const clampedX = Math.min(Math.max(chartX, Math.min(rangeStart, rangeEnd)), Math.max(rangeStart, rangeEnd));
          const ratio = (clampedX - rangeStart) / (rangeEnd - rangeStart);
          return domainStart + ratio * (domainEnd - domainStart);
        }
      }
    }

    return resolveActiveEpoch(state);
  };

  const clearLocalZoomDrag = (): void => {
    setZoomDragEpoch(null);
    setZoomOverlayPx(null);
  };

  const handleChartMouseDown = (state: ChartMouseState | undefined): void => {
    if (!state) return;
    const chartX = resolveChartX(state);
    const plotBounds = resolvePlotBounds(state);
    if (chartX === null || !plotBounds) return;
    const epoch = resolveZoomEpoch(state, chartX);
    if (epoch === null) return;
    const clampedX = Math.min(Math.max(chartX, plotBounds.left), plotBounds.right);

    setZoomDragEpoch({ start: epoch, end: epoch });
    setZoomOverlayPx({
      start: clampedX,
      end: clampedX,
      plotLeft: plotBounds.left,
      plotRight: plotBounds.right
    });
  };

  const handleChartMouseMove = (state: ChartMouseState | undefined): void => {
    if (!zoomDragEpoch || !zoomOverlayPx || !state) return;

    const chartX = resolveChartX(state);
    if (chartX === null) return;

    const epoch = resolveZoomEpoch(state, chartX);
    if (epoch !== null) {
      setZoomDragEpoch((previous) => (previous ? { ...previous, end: epoch } : previous));
    }

    setZoomOverlayPx((previous) => {
      if (!previous) return previous;
      const clampedX = Math.min(Math.max(chartX, previous.plotLeft), previous.plotRight);
      return { ...previous, end: clampedX };
    });
  };

  const handleChartMouseUp = (state: ChartMouseState | undefined): void => {
    if (!zoomDragEpoch) {
      clearLocalZoomDrag();
      return;
    }

    const chartX = resolveChartX(state);
    const epoch = resolveZoomEpoch(state, chartX);
    const start = zoomDragEpoch.start;
    const end = epoch ?? zoomDragEpoch.end;
    const dragWidthPx = zoomOverlayPx ? Math.abs(zoomOverlayPx.end - zoomOverlayPx.start) : 0;

    clearLocalZoomDrag();
    if (dragWidthPx < 6) return;

    const from = Math.min(start, end);
    const to = Math.max(start, end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to - from < 1000) return;
    onZoomCommit(from, to);
  };

  return (
    <article className={`sim-chart panel${isPrimary ? " is-primary" : ""}${isWide ? " is-wide" : ""}`}>
      <header>
        <h4>{title}</h4>
      </header>

      <div className="sim-chart-legend">
        {chartSeries.map((entry, index) => {
          const active = visibleSeriesIds.includes(entry.id);
          return (
            <button
              key={entry.id}
              type="button"
              className={`sim-legend-item${active ? " is-active" : ""}`}
              onClick={() => onToggleSeries(entry.id)}
            >
              <span
                className="metric-color"
                style={{ background: colorBySeriesId.get(entry.id) || CHART_COLORS[index % CHART_COLORS.length] }}
              />
              <span>{entry.metric}</span>
            </button>
          );
        })}
      </div>

      {chartRows.length === 0 || visibleSeries.length === 0 ? (
        <EmptyState title="No chart data" message="Adjust time window or selected metrics." />
      ) : (
        <div className="sim-chart-canvas" ref={canvasRef}>
          {zoomOverlayStyle ? <div className="sim-zoom-overlay" style={zoomOverlayStyle} /> : null}
          <TimeseriesPlot height={TIMESERIES_CHART_HEIGHT}
              data={chartRows}
              margin={{ top: 16, right: 12, left: 8, bottom: 10 }}
              barCategoryGap="24%"
              barGap={2}
              onMouseDown={(state) => handleChartMouseDown(state as ChartMouseState)}
              onMouseMove={(state) => handleChartMouseMove(state as ChartMouseState)}
              onMouseUp={(state) => handleChartMouseUp(state as ChartMouseState)}
              onMouseLeave={() => handleChartMouseUp(undefined)}
              onDoubleClick={() => {
                clearLocalZoomDrag();
                onZoomReset();
              }}
            >
              <XAxis
                type="number"
                dataKey="epochMs"
                scale="time"
                domain={xDomain}
                allowDataOverflow
                padding={{ left: 6, right: 6 }}
                ticks={xTicks}
                interval={0}
                tickFormatter={(value) => formatAxisTick(Number(value), xTickStepMs, firstTickEpoch)}
                minTickGap={26}
                tick={{ fontSize: 11 }}
                tickMargin={8}
                stroke="var(--text-soft)"
              />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 11 }}
                tickFormatter={formatYAxisTick}
                stroke="var(--text-soft)"
                width={54}
                tickMargin={6}
                unit={primaryUnit !== "value" ? primaryUnit : ""}
                domain={leftSocAxis ? [0, 100] : leftDomain || ["auto", "auto"]}
                ticks={leftSocAxis ? socTicks : leftTicks}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={secondaryUnit ? { fontSize: 11 } : false}
                tickLine={Boolean(secondaryUnit)}
                axisLine={Boolean(secondaryUnit)}
                tickFormatter={formatYAxisTick}
                stroke="var(--text-soft)"
                width={56}
                tickMargin={6}
                unit={secondaryUnit && secondaryUnit !== "value" ? secondaryUnit : ""}
                domain={
                  secondaryUnit
                    ? rightSocAxis
                      ? [0, 100]
                      : rightDomain || ["auto", "auto"]
                    : [0, 1]
                }
                ticks={secondaryUnit ? (rightSocAxis ? socTicks : rightTicks) : []}
              />
              {chargerOverlay.intervals.map((interval, index) => (
                <ReferenceArea
                  key={`charger-interval-${index}-${interval.startEpochMs}-${interval.endEpochMs}`}
                  xAxisId={0}
                  yAxisId="left"
                  x1={interval.startEpochMs}
                  x2={interval.endEpochMs}
                  ifOverflow="extendDomain"
                  fill="#1db97f"
                  fillOpacity={0.14}
                  strokeOpacity={0}
                />
              ))}
              <Tooltip
                content={(state) =>
                  renderTooltipContent(
                    state as unknown as { active?: boolean; payload?: ChartTooltipPayloadRow[]; label?: unknown }
                  )
                }
              />
              {visibleSeries.map((entry, index) => (
                !shouldRenderAsBar(entry) ? (
                  <Line
                    key={entry.id}
                    type="monotone"
                    dataKey={entry.id}
                    yAxisId={axisIdForSeries(entry)}
                    stroke={colorBySeriesId.get(entry.id) || CHART_COLORS[index % CHART_COLORS.length]}
                    strokeWidth={2.2}
                    connectNulls={false}
                    dot={false}
                    activeDot={false}
                    isAnimationActive={false}
                  />
                ) : (
                  <Bar
                    key={entry.id}
                    dataKey={entry.id}
                    yAxisId={axisIdForSeries(entry)}
                    barSize={8}
                    stroke={colorBySeriesId.get(entry.id) || CHART_COLORS[index % CHART_COLORS.length]}
                    strokeWidth={0.5}
                    fill={colorBySeriesId.get(entry.id) || CHART_COLORS[index % CHART_COLORS.length]}
                    fillOpacity={0.75}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />
                )
              ))}
              {chargerOverlay.events.map((event, index) => (
                <ReferenceLine
                  key={`charger-event-${index}-${event.type}-${event.epochMs}`}
                  xAxisId={0}
                  yAxisId="left"
                  x={event.epochMs}
                  ifOverflow="extendDomain"
                  stroke={event.type === "connect" ? "#1db97f" : "#ea5a5a"}
                  strokeDasharray="5 4"
                  strokeWidth={2.1}
                />
              ))}
            </TimeseriesPlot>
        </div>
      )}
    </article>
  );
}

export function JobDetailPage(): JSX.Element {
  const navigate = useNavigate();
  const { jobId = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get("tab");
  const activeTab: DetailTab = isValidTab(tabParam) ? tabParam : "overview";
  const fromParam = searchParams.get("from");
  const backTarget = resolveBackTarget(fromParam);

  const [selectedNodeId, setSelectedNodeId] = useState("__community__");
  const [selectedBuildingNodeIds, setSelectedBuildingNodeIds] = useState<string[]>([]);
  const [selectedAssetNodeIds, setSelectedAssetNodeIds] = useState<string[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [selectedEpisode, setSelectedEpisode] = useState<string | null>(null);
  const [timePreset, setTimePreset] = useState<TimePreset>("7d");
  const [selectedGranularityMs, setSelectedGranularityMs] = useState<GranularityMs>(1 * HOUR_MS);
  const [windowStartMs, setWindowStartMs] = useState<number | null>(null);
  const [useCustomRange, setUseCustomRange] = useState(false);
  const [customRangeSource, setCustomRangeSource] = useState<CustomRangeSource>(null);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [rangePopoverOpen, setRangePopoverOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [activeDateField, setActiveDateField] = useState<"from" | "to" | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<Date | undefined>(undefined);
  const [visibleSeries, setVisibleSeries] = useState<Record<string, string[]>>({});
  const [zoomHistory, setZoomHistory] = useState<ZoomHistoryEntry[]>([]);
  const [kpiSearch, setKpiSearch] = useState("");
  const [selectedKpiScopeId, setSelectedKpiScopeId] = useState("community");
  const [kpiFamilyFilter, setKpiFamilyFilter] = useState<KpiFamily | "all">("all");
  const [showKpiNa, setShowKpiNa] = useState(false);
  const [kpiDrilldownOpen, setKpiDrilldownOpen] = useState(false);
  const kpiDrilldownRef = useRef<HTMLElement | null>(null);
  const [selectedDeployScopeId, setSelectedDeployScopeId] = useState("community");
  const [deployManifestPreviewOpen, setDeployManifestPreviewOpen] = useState(false);
  const [deployActionError, setDeployActionError] = useState<string | null>(null);
  const [deployDownloadBusyKey, setDeployDownloadBusyKey] = useState<string | null>(null);
  const [overviewLogsOpen, setOverviewLogsOpen] = useState(false);
  const [overviewKpiJobId, setOverviewKpiJobId] = useState<string | null>(null);
  const [overviewLogsDownloading, setOverviewLogsDownloading] = useState(false);
  const [overviewLogsDownloadError, setOverviewLogsDownloadError] = useState<string | null>(null);
  const [configPreviewOpen, setConfigPreviewOpen] = useState(false);
  const [configPreviewTarget, setConfigPreviewTarget] = useState("");
  const [configPreviewLabel, setConfigPreviewLabel] = useState("");
  const [configPreviewMode, setConfigPreviewMode] = useState<"base" | "resolved">("base");
  const [configPreviewJobId, setConfigPreviewJobId] = useState("");
  const queryClient = useQueryClient();
  const previousStatus = useRef<{ jobId: string; status: string }>();

  const statusQuery = useQuery({
    queryKey: ["job-status", jobId],
    queryFn: ({ signal }) => getJobStatus(jobId, signal),
    enabled: Boolean(jobId),
    refetchInterval: (query) => TERMINAL_STATUSES.has(query.state.data?.status || "") ? false : JOB_STATUS_POLL_MS
  });
  const status = statusQuery.data?.status || "unknown";
  const isCompleted = isCompletedForResults(status);
  const wantsOverviewKpis = activeTab === "overview" && overviewKpiJobId === jobId;
  const wantsResults = Boolean(jobId && isCompleted && (activeTab !== "overview" || wantsOverviewKpis));
  const detailPollInterval = TERMINAL_STATUSES.has(status) ? false : JOB_PROGRESS_POLL_MS;

  const infoQuery = useQuery({
    queryKey: ["job-info", jobId],
    queryFn: ({ signal }) => getJobInfo(jobId, signal),
    enabled: Boolean(jobId),
    staleTime: JOB_PROGRESS_POLL_MS,
    refetchInterval: detailPollInterval
  });
  const refetchInfo = infoQuery.refetch;
  useEffect(() => {
    if (!statusQuery.data) return;
    const previous = previousStatus.current;
    previousStatus.current = { jobId, status };
    if (previous?.jobId === jobId && previous.status !== status) {
      void refetchInfo();
    }
  }, [jobId, statusQuery.data, status, refetchInfo]);

  const progressQuery = useQuery({
    queryKey: ["job-progress", jobId, status],
    queryFn: ({ signal }) => getJobProgress(jobId, signal),
    enabled: Boolean(jobId && statusQuery.isSuccess && !isCompleted && activeTab === "overview"),
    staleTime: JOB_PROGRESS_POLL_MS,
    refetchInterval: detailPollInterval
  });

  const resultQuery = useQuery({
    queryKey: ["job-result", jobId, status],
    queryFn: ({ signal }) => getJobResult(jobId, signal),
    enabled: wantsResults,
    staleTime: JOB_PROGRESS_POLL_MS
  });

  const overviewLogs = useJobLogsPolling(jobId, {
    enabled: Boolean(activeTab === "overview" && overviewLogsOpen && jobId),
    pollMs: LOGS_POLL_MS,
    tailLines: 300
  });

  const configPreviewQuery = useQuery({
    queryKey: ["job-config-preview", configPreviewMode, configPreviewTarget, configPreviewJobId],
    queryFn: async () => {
      if (configPreviewMode === "resolved") {
        const payload = await getJobResolvedConfig(configPreviewJobId);
        return payload.yaml_content;
      }

      const baseName = resolveConfigLabel(configPreviewTarget);
      const availableConfigs = TRAINING_ENABLED ? [] : await queryClient.ensureQueryData({
        queryKey: ["configs"],
        queryFn: listExperimentConfigs
      }).catch(() => []);
      const name = availableConfigs.find((item) => item === configPreviewTarget || item === baseName) || baseName;
      const payload = await getExperimentConfig(name);
      return payload.yaml_content;
    },
    enabled: Boolean(
      configPreviewOpen &&
        ((configPreviewMode === "base" && configPreviewTarget) ||
          (configPreviewMode === "resolved" && configPreviewJobId))
    )
  });

  const isLoading = statusQuery.isPending || (statusQuery.isSuccess && infoQuery.isPending);
  const resultError = activeTab !== "overview" && resultQuery.isError;

  useEffect(() => {
    if (activeTab === "overview") return;
    setOverviewLogsOpen(false);
    setConfigPreviewOpen(false);
    setConfigPreviewTarget("");
    setConfigPreviewLabel("");
    setConfigPreviewMode("base");
    setConfigPreviewJobId("");
    if (activeTab !== "deploy") {
      setDeployManifestPreviewOpen(false);
      setDeployActionError(null);
      setDeployDownloadBusyKey(null);
    }
  }, [activeTab]);

  const simulationDataAvailable = findSimulationDataAvailable(resultQuery.data);
  const simulationDataDir = useMemo(() => findSimulationDataDir(resultQuery.data), [resultQuery.data]);
  const simulationDataSessionDefault = useMemo(
    () => findSimulationDataSessionDefault(resultQuery.data),
    [resultQuery.data]
  );

  const simulationIndexQuery = useQuery({
    queryKey: ["simulation-data-index", jobId, status, simulationDataAvailable, simulationDataDir, simulationDataSessionDefault],
    queryFn: () =>
      getSimulationDataIndex({
        jobId,
        simulationDataDir,
        simulationDataAvailable,
        simulationDataSessionDefault
      }),
    enabled: wantsResults && resultQuery.isSuccess,
    retry: false
  });
  const resultsLoading = resultQuery.isPending || simulationIndexQuery.isPending;

  const latestSimulationFiles = useMemo(
    () => filterFilesToLatestEpisode(simulationIndexQuery.data?.files || []),
    [simulationIndexQuery.data?.files]
  );

  const simulationTree = useMemo(() => {
    if (latestSimulationFiles.length === 0) return null;
    return buildSimulationTree(latestSimulationFiles);
  }, [latestSimulationFiles]);

  const treeNodes = useMemo(
    () => (simulationTree ? flattenTreeNodes(simulationTree) : []),
    [simulationTree]
  );
  const treeNodeMap = useMemo(() => new Map(treeNodes.map((node) => [node.id, node])), [treeNodes]);
  const treeOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    treeNodes.forEach((node, index) => {
      map.set(node.id, index);
    });
    return map;
  }, [treeNodes]);
  const parentNodeMap = useMemo(() => {
    const map = new Map<string, string>();
    function walk(node: SimulationTreeNode): void {
      node.children.forEach((child) => {
        map.set(child.id, node.id);
        walk(child);
      });
    }
    if (simulationTree) walk(simulationTree);
    return map;
  }, [simulationTree]);

  const episodes = useMemo(
    () => listEpisodes(latestSimulationFiles),
    [latestSimulationFiles]
  );

  useEffect(() => {
    if (!simulationTree) return;
    if (selectedNodeId !== "__community__" && !treeNodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId("__community__");
      setSelectedBuildingNodeIds([]);
      setSelectedAssetNodeIds([]);
    }

    setExpandedNodes((previous) => {
      if (previous.size > 0) return previous;
      return new Set<string>();
    });
  }, [selectedNodeId, simulationTree, treeNodes]);

  useEffect(() => {
    setSelectedAssetNodeIds((previous) => previous.filter((nodeId) => treeNodeMap.has(nodeId)));
    setSelectedBuildingNodeIds((previous) => previous.filter((nodeId) => treeNodeMap.has(nodeId)));
  }, [treeNodeMap]);

  useEffect(() => {
    if (episodes.length === 0) {
      setSelectedEpisode(null);
      return;
    }
    if (!selectedEpisode || !episodes.includes(selectedEpisode)) {
      setSelectedEpisode(latestEpisode(latestSimulationFiles));
    }
  }, [episodes, selectedEpisode, latestSimulationFiles]);

  const selectedNode = useMemo(() => {
    if (selectedNodeId === "__community__") return null;
    return treeNodeMap.get(selectedNodeId) || null;
  }, [selectedNodeId, treeNodeMap]);

  const communityFileRefs = useMemo(() => {
    return latestSimulationFiles.filter((file) => file.kind === "community").map((file) => file.relativePath);
  }, [latestSimulationFiles]);
  const pricingFileRefs = useMemo(() => {
    return latestSimulationFiles.filter((file) => file.kind === "pricing").map((file) => file.relativePath);
  }, [latestSimulationFiles]);

  const selectedFileRefs = useMemo(() => {
    if (!simulationIndexQuery.data?.files) return [];
    const files = latestSimulationFiles;

    const baseRefs =
      selectedNodeId === "__community__"
        ? [communityFileRefs[0], pricingFileRefs[0]].filter((item): item is string => Boolean(item))
        : selectedBuildingNodeIds.length > 0
          ? selectedBuildingNodeIds.flatMap((nodeId) => treeNodeMap.get(nodeId)?.fileRefs || [])
          : selectedNode
            ? selectedNode.fileRefs
            : [];

    const overlayRefs = selectedAssetNodeIds.flatMap((nodeId) => {
      const node = treeNodeMap.get(nodeId);
      return node ? node.fileRefs : [];
    });

    const refsByEpisode = filterFileRefsByEpisode(
      Array.from(new Set([...baseRefs, ...overlayRefs])),
      files,
      selectedEpisode
    );
    return refsByEpisode;
  }, [
    communityFileRefs,
    pricingFileRefs,
    selectedBuildingNodeIds,
    selectedAssetNodeIds,
    selectedEpisode,
    selectedNode,
    selectedNodeId,
    latestSimulationFiles,
    simulationIndexQuery.data?.files,
    treeNodeMap
  ]);

  const timeseriesQuery = useQuery({
    queryKey: [
      "simulation-timeseries",
      jobId,
      selectedNodeId,
      selectedBuildingNodeIds.join("|"),
      selectedEpisode || "all",
      selectedFileRefs.join("|")
    ],
    queryFn: async (): Promise<TimeseriesBundle[]> => {
      const source = simulationIndexQuery.data as SimulationDataSource;
      const bundles = await Promise.all(
        selectedFileRefs.map(async (fileRef) => {
          const content = await readSimulationDataFile(source, fileRef);
          const parsed = loadSimulationCsv(content, fileRef).sort(
            (a, b) => rankMetric(a.metric) - rankMetric(b.metric)
          );
          const stateSeries = parsed.find((entry) => isChargerStateSeries(entry));
          const chargerSamples = isChargerFileRef(fileRef)
            ? (() => {
                const extracted = extractChargerStateSamples(content);
                if (extracted.length > 0) return extracted;
                return buildChargerSamplesFromStateSeries(stateSeries);
              })()
            : [];
          const withoutChargerState = parsed.filter((entry) => !isChargerStateSeries(entry));
          const withChargerNet = mergeChargerNetSeries(fileRef, withoutChargerState);
          const mergedSeries = isChargerFileRef(fileRef)
            ? keepPreferredEvSocSeries(withChargerNet)
            : withChargerNet;
          const evSeriesFiltered = isElectricVehicleFileRef(fileRef)
            ? mergedSeries.filter((entry) => !isBatteryCapacitySeries(entry))
            : mergedSeries;
          const isCommunityCsv = isCommunityFileRef(fileRef);
          let series: SimulationSeries[] = isCommunityCsv
            ? evSeriesFiltered.slice(0, 8)
            : evSeriesFiltered.slice(0, 6);
          if (isChargerFileRef(fileRef)) {
            const preferred = [
              evSeriesFiltered.find((entry) => entry.metric.toLowerCase().includes("charger_net")),
              evSeriesFiltered.find((entry) => isEvSocSeries(entry)),
              evSeriesFiltered.find((entry) => isRequiredSocSeries(entry)),
              evSeriesFiltered.find((entry) => isEstimatedSocSeries(entry))
            ].filter((entry): entry is SimulationSeries => Boolean(entry));
            const preferredIds = new Set(preferred.map((entry) => entry.id));
            const remaining = evSeriesFiltered.filter((entry) => !preferredIds.has(entry.id));
            series = [...preferred, ...remaining].slice(0, 6);
          }
          return {
            fileRef,
            title: resolveFileTitle(fileRef),
            series,
            chargerActivity: chargerSamples.length > 0 ? { samples: chargerSamples } : undefined
          };
        })
      );

      return bundles.filter((bundle) => bundle.series.length > 0);
    },
    enabled:
      Boolean(activeTab === "timeseries" && isCompleted && simulationIndexQuery.data) &&
      selectedFileRefs.length > 0
  });

  const kpiFilePath = useMemo(() => {
    const files = simulationIndexQuery.data?.files || [];
    const direct = files.find((file) => file.kind === "kpi");
    return direct?.relativePath || null;
  }, [simulationIndexQuery.data?.files]);

  const kpiCsvQuery = useQuery({
    queryKey: ["simulation-kpis", jobId, kpiFilePath || ""],
    queryFn: async (): Promise<{ rows: KpiMatrixRow[]; entries: KpiEntry[] }> => {
      const source = simulationIndexQuery.data as SimulationDataSource;
      if (!kpiFilePath) return { rows: [], entries: [] };
      const content = await readSimulationDataFile(source, kpiFilePath);
      const parsed = extractKpisFromSimulationData(content);
      return {
        rows: parsed.rows,
        entries: parsed.entries
      };
    },
    enabled: Boolean((activeTab === "kpis" || wantsOverviewKpis) && isCompleted && simulationIndexQuery.data && kpiFilePath)
  });

  const kpiRows = useMemo(() => kpiCsvQuery.data?.rows || [], [kpiCsvQuery.data?.rows]);

  const fallbackKpis = useMemo(() => extractKpis(resultQuery.data), [resultQuery.data]);
  const displayKpis = useMemo(() => {
    if (kpiCsvQuery.data?.entries && kpiCsvQuery.data.entries.length > 0) {
      return kpiCsvQuery.data.entries;
    }
    return fallbackKpis;
  }, [fallbackKpis, kpiCsvQuery.data?.entries]);

  const deployManifestQuery = useQuery({
    queryKey: [
      "deploy-bundle-manifest",
      jobId,
      simulationIndexQuery.data?.provider || "none",
      simulationIndexQuery.data?.session || "none"
    ],
    queryFn: async (): Promise<DeployManifestData | null> => {
      const localManifest = await readExampleBundleManifest(jobId);
      if (localManifest) {
        return {
          content: localManifest.content,
          relativePath: localManifest.relativePath,
          source: "mock",
          backendBasePrefix: "",
          manifest: parseJsonRecord(localManifest.content)
        };
      }

      const source = simulationIndexQuery.data as SimulationDataSource | undefined;
      if (!source || source.provider !== "backend") return null;

      const backendManifest = await readBackendBundleManifest(source.jobId, source.session);
      if (!backendManifest) return null;

      return {
        content: backendManifest.content,
        relativePath: backendManifest.relativePath,
        source: "backend",
        backendBasePrefix: backendManifest.basePrefix,
        manifest: parseJsonRecord(backendManifest.content)
      };
    },
    enabled: Boolean(activeTab === "deploy" && isCompleted && jobId && simulationIndexQuery.isSuccess)
  });

  const kpiCommunityLabel =
    typeof infoQuery.data?.community_name === "string" && infoQuery.data.community_name.trim() !== ""
      ? infoQuery.data.community_name.trim()
      : typeof infoQuery.data?.energy_community === "string" && infoQuery.data.energy_community.trim() !== ""
        ? infoQuery.data.energy_community.trim()
        : "Solar Community";

  const deployBuildingScopes = useMemo(() => {
    return treeNodes
      .filter((node) => node.kind === "building")
      .map((node, order) => {
        return {
          id: node.id,
          label: node.label,
          buildingKey: parseTreeNodeBuildingKey(node),
          order
        };
      })
      .sort((left, right) => left.order - right.order);
  }, [treeNodes]);

  const deployTreeRoot = useMemo<SimulationTreeNode>(
    () => ({
      id: "deploy-root",
      label: "Model artifacts",
      kind: "root",
      selectable: false,
      fileRefs: [],
      children: deployBuildingScopes.map((scope) => ({
        id: scope.id,
        label: scope.label,
        kind: "building",
        selectable: true,
        fileRefs: [],
        children: []
      }))
    }),
    [deployBuildingScopes]
  );

  useEffect(() => {
    if (selectedDeployScopeId === "community") return;
    if (!deployBuildingScopes.some((scope) => scope.id === selectedDeployScopeId)) {
      setSelectedDeployScopeId("community");
    }
  }, [deployBuildingScopes, selectedDeployScopeId]);

  const selectedDeployBuildingScope = useMemo(
    () => deployBuildingScopes.find((scope) => scope.id === selectedDeployScopeId) || null,
    [deployBuildingScopes, selectedDeployScopeId]
  );

  const deployAgentArtifacts = useMemo<DeployArtifactRow[]>(() => {
    const manifest = deployManifestQuery.data?.manifest;
    const agentRecord = asRecord(manifest?.agent);
    const artifacts = Array.isArray(agentRecord?.artifacts) ? agentRecord.artifacts : [];
    const buildingNames = asRecord(manifest?.environment)?.building_names;
    const centralAgent = asRecord(manifest?.simulator)?.central_agent === true;
    return artifacts
      .map((item) => {
        const record = asRecord(item);
        if (!record) return null;
        const path = readStringValue(record.path);
        if (!path) return null;
        const normalizedPath = path.replace(/^\.?\//, "");
        const format = readStringValue(record.format);
        const isOnnx = normalizedPath.toLowerCase().endsWith(".onnx") || (format || "").toLowerCase() === "onnx";
        if (!isOnnx) return null;

        const agentIndex = readAgentIndex(record.agent_index);
        const config = asRecord(record.config);
        const buildingName = !centralAgent && agentIndex !== null && Array.isArray(buildingNames)
          ? readStringValue(buildingNames[agentIndex])
          : null;
        const legacyBuildingId = inferBuildingFromAgentConfig(config) ?? (agentIndex !== null ? agentIndex + 1 : null);
        const buildingKey = buildingName
          ? parseKpiEntityBuildingKey(buildingName) ?? canonicalSiteKey(buildingName)
          : legacyBuildingId?.toString() ?? null;

        return {
          agentIndex,
          buildingKey,
          format,
          path: normalizedPath,
          observationDimension: readNumberValue(record.observation_dimension),
          actionDimension: readNumberValue(record.action_dimension),
          actionNames: readStringArrayValue(asRecord(config)?.action_order),
          onnxUrl: resolveExampleOnnxAssetUrl(jobId, normalizedPath)
        };
      })
      .filter((artifact): artifact is DeployArtifactRow => Boolean(artifact));
  }, [deployManifestQuery.data?.manifest, jobId]);

  const deployOnnxByBuilding = useMemo(() => {
    const map = new Map<string, DeployArtifactRow>();
    deployAgentArtifacts.forEach((artifact) => {
      if (artifact.buildingKey === null || map.has(artifact.buildingKey)) return;
      map.set(artifact.buildingKey, artifact);
    });
    return map;
  }, [deployAgentArtifacts]);

  const selectedDeployOnnx = useMemo(() => {
    const buildingKey = selectedDeployBuildingScope?.buildingKey;
    return buildingKey ? deployOnnxByBuilding.get(buildingKey) ?? null : null;
  }, [deployOnnxByBuilding, selectedDeployBuildingScope]);

  const deployManifestSummary = useMemo(() => {
    const manifest = deployManifestQuery.data?.manifest;
    const metadata = asRecord(manifest?.metadata);
    const algorithm = asRecord(manifest?.algorithm);
    const agent = asRecord(manifest?.agent);
    const generatedAt = readStringValue(manifest?.generated_at) || "-";
    const algorithmName = readStringValue(algorithm?.name) || "-";
    const agentFormat = readStringValue(agent?.format) || "-";
    const runName = readStringValue(metadata?.run_name) || "-";
    return {
      generatedAt,
      algorithmName,
      agentFormat,
      runName,
      modelCount: deployAgentArtifacts.length
    };
  }, [deployAgentArtifacts.length, deployManifestQuery.data?.manifest]);

  const selectedOnnxGraphQuery = useQuery({
    queryKey: [
      "deploy-onnx-graph",
      jobId,
      selectedDeployOnnx?.path || "",
      selectedDeployOnnx?.onnxUrl || "",
      deployManifestQuery.data?.source || "none",
      deployManifestQuery.data?.backendBasePrefix || "",
      simulationIndexQuery.data?.session || "latest"
    ],
    queryFn: async (): Promise<OnnxGraphSummary> => {
      if (!selectedDeployOnnx) {
        return { nodes: [], initializers: [], inputs: [], outputs: [], operatorCounts: [] };
      }

      let buffer: ArrayBuffer | null = null;
      if (selectedDeployOnnx.onnxUrl) {
        const response = await fetch(selectedDeployOnnx.onnxUrl);
        if (!response.ok) throw new Error("Could not fetch example ONNX model.");
        buffer = await response.arrayBuffer();
      } else if (deployManifestQuery.data?.source === "backend") {
        const downloaded = await readBackendBundleFileAsBlob(
          jobId,
          simulationIndexQuery.data?.session || "latest",
          selectedDeployOnnx.path,
          deployManifestQuery.data.backendBasePrefix
        );
        if (!downloaded) throw new Error("Could not fetch backend ONNX model.");
        buffer = await downloaded.blob.arrayBuffer();
      }

      if (!buffer) {
        return { nodes: [], initializers: [], inputs: [], outputs: [], operatorCounts: [] };
      }
      return parseOnnxGraph(buffer);
    },
    enabled: Boolean(activeTab === "deploy" && isCompleted && selectedDeployScopeId !== "community" && selectedDeployOnnx),
    staleTime: Infinity
  });

  const selectedDeployContract = useMemo<DeployManifestContract | null>(() => {
    const manifest = deployManifestQuery.data?.manifest;
    if (!manifest || !selectedDeployOnnx) return null;
    const agentIndex = selectedDeployOnnx.agentIndex;
    const environment = asRecord(manifest.environment);
    const rewardFunction = asRecord(environment?.reward_function);
    const wrapperReward = asRecord(environment?.wrapper_reward);
    const rewardParams = asRecord(rewardFunction?.params);
    const observations = readAgentStringArray(environment?.observation_names, agentIndex);
    const manifestActions = readAgentStringArray(environment?.action_names_by_agent, agentIndex);
    const actions = manifestActions.length > 0 ? manifestActions : selectedDeployOnnx.actionNames;

    return {
      observations,
      actions,
      rewardName: readStringValue(rewardFunction?.name),
      rewardParamCount: rewardParams ? Object.keys(rewardParams).length : 0,
      wrapperRewardEnabled: readBooleanValue(wrapperReward?.enabled)
    };
  }, [deployManifestQuery.data?.manifest, selectedDeployOnnx]);

  const deployManifestVisualSummary = useMemo(() => {
    const manifest = deployManifestQuery.data?.manifest;
    if (!manifest) return null;
    const topology = asRecord(manifest.topology);
    const environment = asRecord(manifest.environment);
    const rewardFunction = asRecord(environment?.reward_function);
    const wrapperReward = asRecord(environment?.wrapper_reward);
    const observationGroups = Array.isArray(environment?.observation_names)
      ? environment.observation_names.map(readStringArrayValue)
      : [];
    const actionNamesByAgent = asRecord(environment?.action_names_by_agent);
    const actionGroups = actionNamesByAgent
      ? Object.values(actionNamesByAgent).map(readStringArrayValue)
      : [];
    const totalObservationNames = observationGroups.reduce((total, group) => total + group.length, 0);
    const uniqueObservationNames = new Set(observationGroups.flat()).size;
    const totalActionNames = actionGroups.reduce((total, group) => total + group.length, 0);
    const rewardParams = asRecord(rewardFunction?.params);

    return {
      agents: readNumberValue(topology?.num_agents),
      observationGroups: observationGroups.length,
      totalObservationNames,
      uniqueObservationNames,
      totalActionNames,
      rewardName: readStringValue(rewardFunction?.name),
      rewardParamCount: rewardParams ? Object.keys(rewardParams).length : 0,
      wrapperRewardEnabled: readBooleanValue(wrapperReward?.enabled)
    };
  }, [deployManifestQuery.data?.manifest]);

  const deployArchitecture = useMemo<{
    rows: NetworkArchitectureRow[];
    stats: NetworkArchitectureStat[];
    description: string;
  }>(() => {
    const manifest = deployManifestQuery.data?.manifest;
    const topology = asRecord(manifest?.topology);
    const observationDimensions = readNumberArrayValue(topology?.observation_dimensions);
    const actionDimensions = readNumberArrayValue(topology?.action_dimensions);
    const numAgents =
      readNumberValue(topology?.num_agents) ||
      deployAgentArtifacts.length ||
      observationDimensions.length ||
      actionDimensions.length ||
      null;
    const totalActionDimensions = actionDimensions.reduce((total, value) => total + value, 0);
    const observationRange = formatDimensionRange(observationDimensions, "input dim", "input dims");
    const actionRange = formatDimensionRange(actionDimensions, "action dim", "action dims");

    if (selectedDeployScopeId !== "community" && selectedDeployOnnx) {
      const agentIndex = selectedDeployOnnx.agentIndex;
      const onnxLayers = visualOnnxLayers(selectedOnnxGraphQuery.data);
      const observationDimension =
        selectedDeployOnnx.observationDimension ??
        (agentIndex !== null ? observationDimensions[agentIndex] : null) ??
        null;
      const actionDimension =
        selectedDeployOnnx.actionDimension ??
        (agentIndex !== null ? actionDimensions[agentIndex] : null) ??
        null;
      const fileName = selectedDeployOnnx.path.split("/").filter(Boolean).pop() || selectedDeployOnnx.path;
      const rows: NetworkArchitectureRow[] = [
        {
          id: `agent-${agentIndex ?? selectedDeployOnnx.path}`,
          label: selectedDeployBuildingScope?.label || `Agent ${agentIndex ?? "-"}`,
          inputLabel: "Observations",
          inputDetail: formatDimensionValue(observationDimension, "feature"),
          outputLabel: "Actions",
          outputDetail: formatDimensionValue(actionDimension, "control"),
          accent: "#16a34a",
          layers: onnxLayers.length > 0 ? onnxLayers : [
            {
              label: "ONNX policy",
              detail: fileName,
              size: null
            }
          ]
        }
      ];
      return {
        rows,
        stats: [
          { label: "Agent", value: agentIndex !== null ? agentIndex : "-" },
          { label: "Input", value: formatDimensionValue(observationDimension, "dim") || "-" },
          { label: "Output", value: formatDimensionValue(actionDimension, "dim") || "-" },
          { label: "Operators", value: selectedOnnxGraphQuery.data?.nodes.length || "-" },
          { label: "Top ops", value: topOperatorLabel(selectedOnnxGraphQuery.data) }
        ],
        description:
          onnxLayers.length > 0
            ? "Parsed from this building's ONNX graph, with manifest observation/action dimensions."
            : "Loaded from this building's deployed artifact record."
      };
    }

    if (!manifest && deployAgentArtifacts.length === 0) {
      return { rows: [], stats: [], description: "" };
    }

    const rows: NetworkArchitectureRow[] = [
      {
        id: "community-policy-bundle",
        label: "Policy bundle",
        inputLabel: "Agents",
        inputDetail: numAgents ? formatDimensionValue(numAgents, "agent") : null,
        outputLabel: "Control actions",
        outputDetail:
          totalActionDimensions > 0
            ? formatDimensionValue(totalActionDimensions, "dim")
            : actionRange,
        accent: "#16a34a",
        layers: [
          {
            label: "ONNX policies",
            size: deployAgentArtifacts.length || numAgents,
            detail: "trained agents"
          }
        ]
      }
    ];

    return {
      rows,
      stats: [
        { label: "Algorithm", value: deployManifestSummary.algorithmName },
        { label: "Models", value: deployAgentArtifacts.length || "-" },
        { label: "Inputs", value: observationRange || "-" },
        { label: "Actions", value: actionRange || "-" }
      ],
      description: "Post-job topology from artifact_manifest.json, using the real observation and action dimensions."
    };
  }, [
    deployAgentArtifacts.length,
    deployManifestQuery.data?.manifest,
    deployManifestSummary.algorithmName,
    selectedOnnxGraphQuery.data,
    selectedDeployBuildingScope?.label,
    selectedDeployOnnx,
    selectedDeployScopeId
  ]);

  const kpiScopes = useMemo<KpiEntityScope[]>(() => {
    if (kpiRows.length === 0) return [];

    const entities = new Set<string>();
    kpiRows.forEach((row) => {
      Object.keys(row.values).forEach((entity) => {
        if (entity.trim()) entities.add(entity);
      });
    });

    if (entities.size === 0) return [];

    const buildingMetaByKey = new Map<string, { id: string; label: string; order: number }>();
    treeNodes.forEach((node, index) => {
      if (node.kind !== "building") return;
      const key = parseTreeNodeBuildingKey(node);
      if (!key || buildingMetaByKey.has(key)) return;
      buildingMetaByKey.set(key, {
        id: node.id,
        label: node.label,
        order: index
      });
    });

    const preferredBuildingLabels = new Map<string, string>();
    kpiRows.forEach((row) => {
      Object.keys(row.values).forEach((entity) => {
        const key = parseKpiEntityBuildingKey(entity);
        if (!key || preferredBuildingLabels.has(key)) return;
        preferredBuildingLabels.set(key, formatKpiBuildingScopeLabel(key));
      });
    });

    const communityEntities: string[] = [];
    const buildingScopes = new Map<
      string,
      {
        id: string;
        label: string;
        order: number;
        entityKeys: string[];
      }
    >();
    const otherEntities: string[] = [];

    Array.from(entities)
      .sort((a, b) => a.localeCompare(b))
      .forEach((entity) => {
        if (isCommunityEntity(entity)) {
          communityEntities.push(entity);
          return;
        }
        const buildingKey = parseKpiEntityBuildingKey(entity);
        if (buildingKey !== null) {
          const fromTree = buildingMetaByKey.get(buildingKey);
          const scopeId = fromTree?.id || `building:${buildingKey}`;
          const existing = buildingScopes.get(scopeId);
          if (existing) {
            existing.entityKeys.push(entity);
            buildingScopes.set(scopeId, existing);
            return;
          }

          buildingScopes.set(scopeId, {
            id: scopeId,
            label: fromTree?.label || preferredBuildingLabels.get(buildingKey) || formatKpiBuildingScopeLabel(buildingKey),
            order: fromTree?.order ?? Number.MAX_SAFE_INTEGER,
            entityKeys: [entity]
          });
          return;
        }
        otherEntities.push(entity);
      });

    const scopes: KpiEntityScope[] = [];
    if (communityEntities.length > 0) {
      scopes.push({
        id: "community",
        label: kpiCommunityLabel,
        group: "community",
        entityKeys: communityEntities
      });
    }

    Array.from(buildingScopes.values())
      .sort((left, right) => {
        const leftOrder = left.order;
        const rightOrder = right.order;
        if (leftOrder !== rightOrder) return leftOrder - rightOrder;
        return left.label.localeCompare(right.label);
      })
      .forEach((scope) => {
        scopes.push({
          id: scope.id,
          label: scope.label,
          group: "building",
          entityKeys: scope.entityKeys
        });
      });

    if (otherEntities.length > 0) {
      scopes.push({
        id: "other",
        label: "Other entities",
        group: "other",
        entityKeys: otherEntities
      });
    }

    return scopes;
  }, [kpiCommunityLabel, kpiRows, treeNodes]);

  useEffect(() => {
    if (kpiScopes.length === 0) return;
    if (!kpiScopes.some((scope) => scope.id === selectedKpiScopeId)) {
      setSelectedKpiScopeId(kpiScopes[0]!.id);
    }
  }, [kpiScopes, selectedKpiScopeId]);

  const selectedKpiScope = useMemo(
    () => kpiScopes.find((scope) => scope.id === selectedKpiScopeId) || null,
    [kpiScopes, selectedKpiScopeId]
  );
  const kpiTreeRoot = useMemo<SimulationTreeNode>(() => {
    return {
      id: "kpi-root",
      label: "KPI root",
      kind: "root",
      selectable: false,
      fileRefs: [],
      children: kpiScopes
        .filter((scope) => scope.id !== "community")
        .map((scope) => ({
          id: scope.id,
          label: scope.label,
          kind: scope.group === "building" ? "building" : "group",
          selectable: true,
          fileRefs: [],
          children: []
        }))
    };
  }, [kpiScopes]);

  const scopedKpiRows = useMemo<ScopedKpiRow[]>(() => {
    if (kpiRows.length === 0 || !selectedKpiScope) return [];

    const collected = kpiRows.reduce<ScopedKpiRow[]>((acc, row) => {
      const breakdown = selectedKpiScope.entityKeys
        .map((entity) => ({ entity, value: row.values[entity] }))
        .filter((entry): entry is { entity: string; value: number } => typeof entry.value === "number");

      const representative =
        breakdown.length === 0
          ? null
          : breakdown.length === 1
            ? breakdown[0]!.value
            : breakdown.reduce((sum, entry) => sum + entry.value, 0) / breakdown.length;

      acc.push({
        key: row.key,
        label: row.label,
        unit: row.unit,
        value: representative,
        breakdown
      });
      return acc;
    }, []);

    return collected.sort((a, b) => a.label.localeCompare(b.label));
  }, [kpiRows, selectedKpiScope]);

  const flatKpiScorecardRows = useMemo(
    () =>
      displayKpis.map((kpi) => ({
        key: kpi.key,
        label: kpi.label,
        unit: kpi.unit,
        value: kpi.value
      })),
    [displayKpis]
  );
  const activeKpiScorecardRows = scopedKpiRows.length > 0 ? scopedKpiRows : flatKpiScorecardRows;
  const kpiDecisionSignals = useMemo(
    () => resolveKpiScorecardSignals(activeKpiScorecardRows),
    [activeKpiScorecardRows]
  );
  const kpiCostContextSignal = useMemo(
    () => resolveKpiScorecardSignal(activeKpiScorecardRows, KPI_COST_CONTEXT),
    [activeKpiScorecardRows]
  );
  const kpiCostSavingSignal = kpiDecisionSignals.find((signal) => signal.definition.id === "cost-saving-reference") || null;
  const kpiReferenceCostContextSignal =
    kpiCostContextSignal.value !== null && kpiCostSavingSignal !== null && kpiCostSavingSignal.value !== null
      ? {
          ...kpiCostContextSignal,
          value: kpiCostContextSignal.value + kpiCostSavingSignal.value,
          sourceKey: null,
          sourceLabel: null,
          tone: "neutral" as const
        }
      : null;
  const kpiImportantSections = useMemo(
    () => resolveKpiScorecardSections(activeKpiScorecardRows, undefined, selectedKpiScope?.group),
    [activeKpiScorecardRows, selectedKpiScope?.group]
  );

  const groupedKpiRows = useMemo(() => groupScopedKpis(scopedKpiRows), [scopedKpiRows]);
  const selectedKpiLevel = useMemo<KpiLevel | null>(() => {
    if (!selectedKpiScope) return null;
    if (selectedKpiScope.group === "community") return "district";
    if (selectedKpiScope.group === "building") return "building";
    return null;
  }, [selectedKpiScope]);

  const kpiFamilyOptions = useMemo(
    () => sortKpiFamilies(Array.from(new Set(groupedKpiRows.map((row) => row.family)))),
    [groupedKpiRows]
  );

  useEffect(() => {
    if (kpiFamilyFilter !== "all" && !kpiFamilyOptions.includes(kpiFamilyFilter)) {
      setKpiFamilyFilter("all");
    }
  }, [kpiFamilyFilter, kpiFamilyOptions]);

  const filteredKpiGroupRows = useMemo(() => {
    const query = kpiSearch.trim().toLowerCase();
    return groupedKpiRows.filter((row) => {
      if (selectedKpiLevel && row.level !== selectedKpiLevel) return false;
      if (kpiFamilyFilter !== "all" && row.family !== kpiFamilyFilter) return false;
      if (!query) return true;
      return `${row.label} ${row.comparisonKey} ${row.sourceKeys.join(" ")} ${row.subfamilyLabel}`
        .toLowerCase()
        .includes(query);
    });
  }, [groupedKpiRows, kpiSearch, kpiFamilyFilter, selectedKpiLevel]);

  const visibleKpiGroupRows = useMemo(() => {
    if (showKpiNa) return filteredKpiGroupRows;
    return filteredKpiGroupRows.filter((row) => isKpiGroupUsed(row));
  }, [filteredKpiGroupRows, showKpiNa]);

  const kpiSemanticSections = useMemo(
    () => groupRowsByFamilySubfamily(visibleKpiGroupRows),
    [visibleKpiGroupRows]
  );

  const filteredKpis = useMemo(() => {
    const query = kpiSearch.trim().toLowerCase();
    if (!query) return displayKpis;
    return displayKpis.filter((kpi) => {
      const source = kpi.source || "";
      return `${kpi.label} ${source}`.toLowerCase().includes(query);
    });
  }, [displayKpis, kpiSearch]);

  const timeseriesBundles = useMemo(() => timeseriesQuery.data || [], [timeseriesQuery.data]);
  const sourceResolutionMs = useMemo(
    () => inferSeriesResolutionMs(timeseriesBundles.flatMap((bundle) => bundle.series)),
    [timeseriesBundles]
  );

  useEffect(() => {
    if (timeseriesBundles.length === 0) {
      setVisibleSeries({});
      return;
    }

    setVisibleSeries((previous) => {
      const next = { ...previous };
      timeseriesBundles.forEach((bundle) => {
        const currentSelection = next[bundle.fileRef] || [];
        const isCommunityBundle = isCommunityFileRef(bundle.fileRef);
        const isLegacyCommunityPriceOnly =
          isCommunityBundle &&
          currentSelection.length > 0 &&
          currentSelection.every((id) => {
            const selected = bundle.series.find((entry) => entry.id === id);
            return Boolean(selected && isPriceSeries(selected));
          });

        if (currentSelection.length === 0 || isLegacyCommunityPriceOnly) {
          if (isCommunityBundle) {
            const firstChoices = [
              bundle.series.find((entry) => isNetElectricityConsumptionSeries(entry)),
              bundle.series.find((entry) => isSelfConsumptionSeries(entry)),
              bundle.series.find((entry) => isNonShiftableSeries(entry)),
              bundle.series.find((entry) => isConsumptionSeries(entry))
            ].filter((entry): entry is SimulationSeries => Boolean(entry));

            const uniquePreferred = Array.from(new Set(firstChoices.map((entry) => entry.id)));
            if (uniquePreferred.length > 0) {
              next[bundle.fileRef] = uniquePreferred.slice(0, 2);
            } else {
              const fallback = bundle.series
                .filter((entry) => !isPriceSeries(entry))
                .slice(0, 2)
                .map((entry) => entry.id);
              next[bundle.fileRef] =
                fallback.length > 0 ? fallback : bundle.series.slice(0, 2).map((entry) => entry.id);
            }
          } else {
            if (isChargerFileRef(bundle.fileRef)) {
              const preferred = [
                bundle.series.find((entry) => entry.metric.toLowerCase().includes("charger_net")),
                bundle.series.find((entry) => isEvSocSeries(entry)),
                bundle.series.find((entry) => isRequiredSocSeries(entry)),
                bundle.series.find((entry) => isEstimatedSocSeries(entry))
              ].filter((entry): entry is SimulationSeries => Boolean(entry));
              const preferredIds = Array.from(new Set(preferred.map((entry) => entry.id)));
              if (preferredIds.length > 0) {
                next[bundle.fileRef] = preferredIds.slice(0, 4);
                return;
              }
            }

            const pricingSeries = bundle.series.filter((entry) => isPriceSeries(entry));
            if (pricingSeries.length > 0) {
              const nonPredicted = pricingSeries.filter((entry) => !isPredictedPriceSeries(entry));
              const defaults = (nonPredicted.length > 0 ? nonPredicted : pricingSeries).slice(0, 1);
              next[bundle.fileRef] = defaults.map((entry) => entry.id);
              return;
            }

            next[bundle.fileRef] = bundle.series.slice(0, 4).map((entry) => entry.id);
          }
        }
      });
      return next;
    });
  }, [timeseriesBundles]);

  const timeline = useMemo(() => {
    const values = new Set<number>();
    timeseriesBundles.forEach((bundle) => {
      bundle.series.forEach((series) => {
        series.points.forEach((point) => {
          if (typeof point.epochMs === "number") {
            values.add(point.epochMs);
          }
        });
      });
    });
    return Array.from(values).sort((a, b) => a - b);
  }, [timeseriesBundles]);

  const minEpoch = timeline.length > 0 ? timeline[0] : null;
  const maxEpoch = timeline.length > 0 ? timeline[timeline.length - 1] : null;
  const presetDurationMs = timePreset === "all" ? null : TIME_PRESET_MS[timePreset];

  const customRangeStart = parseDateTimeLocal(customFrom);
  const customRangeEnd = parseDateTimeLocal(customTo);
  const presetMaxStart =
    minEpoch !== null && maxEpoch !== null && presetDurationMs !== null
      ? Math.max(minEpoch, maxEpoch - presetDurationMs)
      : null;

  useEffect(() => {
    if (minEpoch === null || maxEpoch === null) {
      setWindowStartMs(null);
      return;
    }

    if (timePreset === "all") {
      setWindowStartMs(minEpoch);
      return;
    }

    if (presetDurationMs === null) return;

    setWindowStartMs((previous) => {
      const defaultStart = alignPresetWindowStart(minEpoch, timePreset);
      if (previous === null) return defaultStart;
      const aligned = alignPresetWindowStart(previous, timePreset);
      const maxStart = presetMaxStart ?? aligned;
      return Math.min(maxStart, Math.max(minEpoch, aligned));
    });
  }, [maxEpoch, minEpoch, presetDurationMs, presetMaxStart, timePreset]);

  const presetRangeStart = useMemo(() => {
    if (timePreset === "all") return minEpoch;
    if (presetDurationMs === null || minEpoch === null || maxEpoch === null) return null;
    const hinted = windowStartMs ?? alignPresetWindowStart(minEpoch, timePreset);
    const maxStart = Math.max(minEpoch, maxEpoch - presetDurationMs);
    return Math.min(maxStart, Math.max(minEpoch, hinted));
  }, [maxEpoch, minEpoch, presetDurationMs, timePreset, windowStartMs]);

  const presetRangeEnd = useMemo(() => {
    if (timePreset === "all") return maxEpoch;
    if (presetRangeStart === null || presetDurationMs === null || maxEpoch === null) return null;
    return Math.min(maxEpoch, presetRangeStart + presetDurationMs);
  }, [maxEpoch, presetDurationMs, presetRangeStart, timePreset]);

  const effectiveDisplayRangeStart = useCustomRange ? customRangeStart : presetRangeStart;
  const effectiveDisplayRangeEnd = useCustomRange ? customRangeEnd : presetRangeEnd;
  const customRangeEndForCharts = resolveInclusiveCustomEnd(customRangeStart, customRangeEnd);
  const effectiveRangeStart = useCustomRange ? customRangeStart : presetRangeStart;
  const effectiveRangeEnd = useCustomRange ? customRangeEndForCharts : presetRangeEnd;
  const chartRangeStart = effectiveRangeStart;
  const chartRangeEnd = effectiveRangeEnd;
  const minimumGranularityMs = useMemo(
    () =>
      resolveMinimumGranularityMs({
        timePreset,
        useCustomRange,
        rangeStart: chartRangeStart,
        rangeEnd: chartRangeEnd,
        sourceResolutionMs
      }),
    [chartRangeEnd, chartRangeStart, sourceResolutionMs, timePreset, useCustomRange]
  );
  const granularityOptions = useMemo(
    () => resolveAvailableGranularityOptions(minimumGranularityMs),
    [minimumGranularityMs]
  );

  useEffect(() => {
    setSelectedGranularityMs((previous) =>
      previous < minimumGranularityMs ? minimumGranularityMs : previous
    );
  }, [minimumGranularityMs]);

  const axisTickStepMs = resolveAxisTickStepMs(
    chartRangeStart,
    chartRangeEnd,
    selectedGranularityMs
  );
  const axisTicks = useMemo(
    () => buildAxisTicks(chartRangeStart, chartRangeEnd, axisTickStepMs),
    [axisTickStepMs, chartRangeEnd, chartRangeStart]
  );
  const canMoveBackward =
    presetDurationMs !== null &&
    minEpoch !== null &&
    (presetRangeStart ?? minEpoch) > minEpoch;
  const canMoveForward =
    presetDurationMs !== null &&
    maxEpoch !== null &&
    (presetRangeEnd ?? maxEpoch) < maxEpoch;

  useEffect(() => {
    if (!rangePopoverOpen) return;
    setDraftFrom(toDateTimeLocal(effectiveDisplayRangeStart));
    setDraftTo(toDateTimeLocal(effectiveDisplayRangeEnd));
  }, [effectiveDisplayRangeEnd, effectiveDisplayRangeStart, rangePopoverOpen]);

  useEffect(() => {
    if (!rangePopoverOpen) return;
    const fromEpoch = parseDateTimeLocal(draftFrom);
    const toEpoch = parseDateTimeLocal(draftTo);
    const anchorEpoch =
      activeDateField === "to"
        ? toEpoch ?? fromEpoch ?? effectiveRangeEnd ?? effectiveRangeStart
        : fromEpoch ?? toEpoch ?? effectiveRangeStart ?? effectiveRangeEnd;
    setCalendarMonth(anchorEpoch === null ? undefined : new Date(anchorEpoch));
  }, [activeDateField, draftFrom, draftTo, effectiveRangeEnd, effectiveRangeStart, rangePopoverOpen]);

  useEffect(() => {
    if (rangePopoverOpen) return;
    setActiveDateField(null);
  }, [rangePopoverOpen]);

  const daysWithData = useMemo(() => {
    const keys = new Set<string>();
    timeline.forEach((epoch) => {
      const day = new Date(epoch);
      keys.add(formatIsoDay(day));
    });
    return keys;
  }, [timeline]);

  const draftFromDate = useMemo(() => {
    const epoch = parseDateTimeLocal(draftFrom);
    return epoch === null ? undefined : new Date(epoch);
  }, [draftFrom]);

  const draftToDate = useMemo(() => {
    const epoch = parseDateTimeLocal(draftTo);
    return epoch === null ? undefined : new Date(epoch);
  }, [draftTo]);

  const infoRecord = asRecord(infoQuery.data);
  const detailsRecord = asRecord(infoRecord?.details);
  const statusDetails = asRecord(asRecord(statusQuery.data)?.details);
  const gpuTiming = unionTimingLabel(
    status,
    statusDetails?.union_run_id ? statusDetails : detailsRecord,
    Math.max(statusQuery.dataUpdatedAt, infoQuery.dataUpdatedAt),
    infoQuery.data?.dispatched_at
  );
  const deucalionOptionsRecord =
    asRecord(infoRecord?.deucalion_options) ||
    asRecord(detailsRecord?.deucalion_options) ||
    null;

  const overviewJobName =
    readStringValue(infoQuery.data?.job_name) ||
    readStringValue(infoQuery.data?.run_name) ||
    readStringValue(infoQuery.data?.experiment_name) ||
    jobId;
  const experimentName =
    readStringValue(infoQuery.data?.experiment_name) ||
    readStringFrom(detailsRecord, ["experiment_name", "experiment"]) ||
    "-";
  const runName =
    readStringValue(infoQuery.data?.run_name) ||
    readStringFrom(detailsRecord, ["run_name", "run"]) ||
    "-";
  const submittedBy =
    readStringValue(infoQuery.data?.submitted_by) ||
    readStringFrom(detailsRecord, ["submitted_by", "submitter", "owner", "user"]) ||
    "-";
  const targetHost =
    readStringValue(infoQuery.data?.target_host) ||
    readStringFrom(detailsRecord, ["target_host", "host", "executor"]) ||
    "auto";

  const baseConfigPath =
    readStringValue(infoQuery.data?.config_path) ||
    readStringFrom(detailsRecord, ["config_path", "config"]) ||
    null;
  const resolvedConfigFile =
    readStringValue(infoQuery.data?.resolved_config_file) ||
    readStringFrom(detailsRecord, ["resolved_config_file", "resolved_config"]) ||
    null;
  const resolvedConfigAvailable =
    Boolean(infoQuery.data?.resolved_config_available) ||
    Boolean(resolvedConfigFile) ||
    isCompleted;
  const baseConfigLabel = resolveConfigLabel(baseConfigPath);
  const resolvedConfigLabel = resolvedConfigFile || "config.resolved.yaml";

  const updatedAt = pickUpdatedAt(progressQuery.data, infoQuery.data);
  const runDurationSeconds =
    typeof infoQuery.data?.run_duration_seconds === "number"
      ? infoQuery.data.run_duration_seconds
      : readNumberFrom(detailsRecord, ["run_duration_seconds", "run_seconds"]);
  const queueWaitSeconds =
    typeof infoQuery.data?.queue_wait_seconds === "number"
      ? infoQuery.data.queue_wait_seconds
      : readNumberFrom(detailsRecord, ["queue_wait_seconds", "queue_seconds", "wait_seconds"]);
  const totalDurationSeconds =
    typeof infoQuery.data?.total_duration_seconds === "number"
      ? infoQuery.data.total_duration_seconds
      : readNumberFrom(detailsRecord, ["total_duration_seconds", "total_seconds"]);
  const submittedAt = infoQuery.data?.submitted_at ?? readDateLikeFrom(detailsRecord, ["submitted_at", "created_at"]);
  const startedAt = infoQuery.data?.started_at ?? readDateLikeFrom(detailsRecord, ["started_at", "slurm_start_time"]);
  const finishedAt = infoQuery.data?.finished_at ?? readDateLikeFrom(detailsRecord, ["finished_at", "ended_at"]);
  const queuedAt = infoQuery.data?.queued_at ?? readDateLikeFrom(detailsRecord, ["queued_at", "slurm_submit_time"]);
  const progressPercent = useMemo(() => {
    if (isCompleted) return 100;
    const payload = progressQuery.data;
    if (!payload) return null;
    const candidates: Array<[string, unknown]> = [
      ["progress_pct", payload.progress_pct],
      ["percent", payload.percent],
      ["progress", payload.progress],
      ["progress_percent", payload.progress_percent],
      ["completion", payload.completion]
    ];
    for (const [key, candidate] of candidates) {
      if (typeof candidate === "number" && Number.isFinite(candidate)) {
        const value =
          key === "progress_pct" || key === "progress_percent"
            ? candidate
            : candidate <= 1
              ? candidate * 100
              : candidate;
        return Math.max(0, Math.min(100, value));
      }
      if (typeof candidate === "string" && candidate.trim() !== "") {
        const parsed = Number(candidate);
        if (Number.isFinite(parsed)) {
          const value =
            key === "progress_pct" || key === "progress_percent"
              ? parsed
              : parsed <= 1
                ? parsed * 100
                : parsed;
          return Math.max(0, Math.min(100, value));
        }
      }
    }
    return null;
  }, [isCompleted, progressQuery.data]);
  const displayStatus = resolveDisplayJobStatus(status, progressPercent);

  function toggleKpiDrilldown(): void {
    setKpiDrilldownOpen((previous) => {
      const next = !previous;
      if (next && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          kpiDrilldownRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
        });
      }
      return next;
    });
  }

  const imageName =
    readStringValue(infoQuery.data?.image) ||
    readStringFrom(infoRecord, ["runtime_image", "container_image", "docker_image", "image_name"]) ||
    readStringFrom(detailsRecord, ["image", "runtime_image", "container_image", "docker_image"]);
  const imageTag =
    readStringFrom(infoRecord, ["image_tag", "tag", "runtime_tag"]) ||
    readStringFrom(detailsRecord, ["image_tag", "tag"]);
  const deucalionAccount =
    readStringFrom(deucalionOptionsRecord, ["account"]) ||
    readStringFrom(detailsRecord, ["slurm_account", "account"]);
  const deucalionPartition =
    readStringFrom(deucalionOptionsRecord, ["partition"]) ||
    readStringFrom(detailsRecord, ["slurm_partition", "partition"]);
  const deucalionCommandMode =
    readStringFrom(deucalionOptionsRecord, ["command_mode", "commandMode"]) ||
    readStringFrom(detailsRecord, ["command_mode"]);
  const cpusPerTask =
    readNumberFrom(deucalionOptionsRecord, ["cpus_per_task", "cpusPerTask"]) ||
    readNumberFrom(detailsRecord, ["slurm_cpus", "cpus_per_task", "cpus"]);
  const memPerTaskGb =
    readNumberFrom(deucalionOptionsRecord, ["mem_gb", "memGb"]) ||
    readNumberFrom(detailsRecord, ["mem_gb", "memory_gb", "slurm_mem_gb"]);
  const gpusPerTask =
    readNumberFrom(deucalionOptionsRecord, ["gpus", "gpu_count", "gpus_per_task"]) ||
    readNumberFrom(detailsRecord, ["slurm_gpus", "gpus"]);
  const computeProfile =
    gpusPerTask && gpusPerTask > 0
      ? "GPU"
      : isGpuLikePartition(deucalionPartition)
        ? "GPU"
        : targetHost.toLowerCase() === "deucalion"
          ? "CPU"
          : null;

  const cpusPerTaskLabel = cpusPerTask !== null ? `${Math.max(0, Math.round(cpusPerTask))}` : "-";
  const memPerTaskLabel = memPerTaskGb !== null ? `${Math.max(0, memPerTaskGb)} GB` : "-";
  const gpusPerTaskLabel =
    gpusPerTask !== null
      ? `${Math.max(0, Math.round(gpusPerTask))}`
      : computeProfile === "CPU"
        ? "0"
        : "-";
  const canOpenResolvedConfig = Boolean(jobId && resolvedConfigAvailable);
  const resultStorage = infoQuery.data?.result_storage;
  const storageCategories = resultStorage?.installed?.categories || {};
  const hasResultFiles = (resultStorage?.installed.file_count || 0) > 0 || simulationDataAvailable === true;
  const isRecoveringResults = status === "recovering";
  const overviewKpis = [kpiCostContextSignal, ...kpiDecisionSignals].filter((signal) => signal.value !== null).slice(0, 3);
  const overviewKpisLoading = resultsLoading || Boolean(kpiFilePath && kpiCsvQuery.isPending);
  const overviewKpisError = resultQuery.isError || simulationIndexQuery.isError || kpiCsvQuery.isError;

  const hasOverviewLogs = overviewLogs.text.trim().length > 0;
  const emailHistory = readEmailNotificationHistory(infoQuery.data);
  const lastEmailNotification = emailHistory.length > 0 ? emailHistory[emailHistory.length - 1] || null : null;
  const lastEmailRabbit = lastEmailNotification?.rabbitmq;
  const lastEmailRabbitTarget = lastEmailRabbit
    ? `${lastEmailRabbit.host || "-"}:${lastEmailRabbit.port || "-"} / ${lastEmailRabbit.queue || "-"}`
    : "-";

  const mlflowUrl = resolveMlflowRunUrl(infoQuery.data);
  const jobDescription =
    typeof infoQuery.data?.description === "string" && infoQuery.data.description.trim() !== ""
      ? infoQuery.data.description.trim()
      : typeof infoQuery.data?.job_description === "string" && infoQuery.data.job_description.trim() !== ""
        ? infoQuery.data.job_description.trim()
        : null;
  const communityLabel = kpiCommunityLabel;
  const isCommunityMode = selectedNodeId === "__community__";
  const isBuildingCompareMode = selectedBuildingNodeIds.length === 2;

  function setTab(nextTab: DetailTab): void {
    const params = new URLSearchParams(searchParams);
    params.set("tab", nextTab);
    setSearchParams(params, { replace: true });
  }

  function openBaseConfigPreview(configPath: string): void {
    setConfigPreviewLabel(resolveConfigLabel(configPath));
    setConfigPreviewTarget(configPath);
    setConfigPreviewMode("base");
    setConfigPreviewJobId("");
    setConfigPreviewOpen(true);
  }

  function openResolvedConfigPreview(): void {
    setConfigPreviewLabel(`Resolved config · ${overviewJobName}`);
    setConfigPreviewTarget("");
    setConfigPreviewMode("resolved");
    setConfigPreviewJobId(jobId);
    setConfigPreviewOpen(true);
  }

  async function downloadOverviewLogs(): Promise<void> {
    if (!jobId || overviewLogsDownloading) return;
    setOverviewLogsDownloadError(null);
    setOverviewLogsDownloading(true);
    try {
      const fullLogs = await getJobFileLogs(jobId);
      if (!fullLogs.trim()) {
        throw new Error("No log file content was returned for this job.");
      }
      triggerBlobDownload(new Blob([fullLogs], { type: "text/plain;charset=utf-8" }), `${jobId}.log`);
    } catch (error) {
      setOverviewLogsDownloadError(error instanceof Error ? error.message : "Could not download job logs.");
    } finally {
      setOverviewLogsDownloading(false);
    }
  }

  async function downloadDeployManifest(): Promise<void> {
    const manifestData = deployManifestQuery.data;
    if (!manifestData?.content) return;
    setDeployActionError(null);
    setDeployDownloadBusyKey("manifest");
    try {
      const blob = new Blob([manifestData.content], { type: "application/json;charset=utf-8" });
      triggerBlobDownload(blob, "artifact_manifest.json");
    } catch (error) {
      setDeployActionError(error instanceof Error ? error.message : "Could not download manifest.");
    } finally {
      setDeployDownloadBusyKey(null);
    }
  }

  async function downloadDeployModel(artifact: DeployArtifactRow): Promise<void> {
    if (!artifact.path) return;
    setDeployActionError(null);
    setDeployDownloadBusyKey(`model:${artifact.path}`);
    try {
      let blob: Blob | null = null;
      if (artifact.onnxUrl) {
        const response = await fetch(artifact.onnxUrl);
        if (!response.ok) {
          throw new Error(`Download failed (${response.status}).`);
        }
        blob = await response.blob();
      } else {
        const source = simulationIndexQuery.data as SimulationDataSource | undefined;
        if (source?.provider === "backend") {
          const downloaded = await readBackendBundleFileAsBlob(
            source.jobId,
            source.session,
            artifact.path,
            deployManifestQuery.data?.backendBasePrefix || ""
          );
          blob = downloaded?.blob || null;
        }
      }

      if (!blob) {
        throw new Error("ONNX file is not available for download in the current source.");
      }

      const fileName = artifact.path.split("/").filter(Boolean).pop() || `agent_${artifact.agentIndex ?? "model"}.onnx`;
      triggerBlobDownload(blob, fileName);
    } catch (error) {
      setDeployActionError(error instanceof Error ? error.message : "Could not download ONNX model.");
    } finally {
      setDeployDownloadBusyKey(null);
    }
  }

  function isOverlayAssetKind(kind: SimulationTreeNode["kind"]): boolean {
    return kind === "battery" || kind === "charger";
  }

  function sortBuildingSelection(ids: string[]): string[] {
    return [...ids].sort((left, right) => {
      const leftOrder = treeOrderMap.get(left) ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = treeOrderMap.get(right) ?? Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder;
    });
  }

  function selectCommunityContext(): void {
    setSelectedNodeId("__community__");
    setSelectedBuildingNodeIds([]);
    setSelectedAssetNodeIds([]);
  }

  function handleTreeSelect(nodeId: string, additive: boolean): void {
    const node = treeNodeMap.get(nodeId);
    if (!node) return;

    if (node.kind === "group") {
      toggleExpand(nodeId);
      return;
    }

    if (node.kind === "building") {
      setSelectedNodeId(nodeId);
      setSelectedAssetNodeIds([]);
      setSelectedBuildingNodeIds((previous) => {
        if (!additive) return [nodeId];
        if (previous.includes(nodeId)) {
          const next = previous.filter((id) => id !== nodeId);
          return sortBuildingSelection(next.length > 0 ? next : [nodeId]);
        }
        if (previous.length === 0) return [nodeId];
        if (previous.length === 1) return sortBuildingSelection([...previous, nodeId]);
        return sortBuildingSelection([previous[1], nodeId]);
      });
      return;
    }

    if (node.kind === "electric_vehicle") {
      setSelectedNodeId(nodeId);
      setSelectedBuildingNodeIds([]);
      setSelectedAssetNodeIds([]);
      return;
    }

    if (isOverlayAssetKind(node.kind)) {
      const parentId = parentNodeMap.get(nodeId);
      const parentNode = parentId ? treeNodeMap.get(parentId) : null;
      const parentIsBuilding = Boolean(parentNode && parentNode.kind === "building");
      const baseContextId = parentIsBuilding && parentId ? parentId : "__community__";

      setSelectedNodeId(baseContextId);
      setSelectedBuildingNodeIds(parentIsBuilding && parentId ? [parentId] : []);
      setSelectedAssetNodeIds((previous) => {
        if (selectedNodeId !== baseContextId) {
          return [nodeId];
        }

        if (previous.includes(nodeId)) {
          return previous.filter((id) => id !== nodeId);
        }

        return Array.from(new Set([...previous, nodeId]));
      });

      if (parentIsBuilding && parentId) {
        setExpandedNodes((previous) => {
          const next = new Set(previous);
          next.add(parentId);
          return next;
        });
      }
      return;
    }

    setSelectedNodeId(nodeId);
    setSelectedBuildingNodeIds([]);
    setSelectedAssetNodeIds([]);
  }

  function shiftPresetWindow(direction: -1 | 1): void {
    if (presetDurationMs === null || maxEpoch === null || minEpoch === null) return;
    const currentStart = presetRangeStart ?? minEpoch;
    const rawNextStart = currentStart + direction * presetDurationMs;
    const maxStart = Math.max(minEpoch, maxEpoch - presetDurationMs);
    const nextStart = Math.min(maxStart, Math.max(minEpoch, rawNextStart));
    const nextEnd = Math.min(maxEpoch, nextStart + presetDurationMs);
    setWindowStartMs(nextStart);
    setUseCustomRange(false);
    setCustomRangeSource(null);
    setCustomFrom(toDateTimeLocal(nextStart));
    setCustomTo(toDateTimeLocal(nextEnd));
  }

  function handleZoomCommit(from: number, to: number): void {
    if (!Number.isFinite(from) || !Number.isFinite(to) || to - from < 1000) return;
    const currentFrom = toDateTimeLocal(effectiveDisplayRangeStart);
    const currentTo = toDateTimeLocal(effectiveDisplayRangeEnd);
    setZoomHistory((previous) => [
      ...previous.slice(-9),
      {
        useCustomRange,
        customRangeSource,
        customFrom: useCustomRange ? customFrom : currentFrom,
        customTo: useCustomRange ? customTo : currentTo,
        timePreset,
        windowStartMs
      }
    ]);

    setUseCustomRange(true);
    setCustomRangeSource("zoom");
    setCustomFrom(toDateTimeLocal(from));
    setCustomTo(toDateTimeLocal(to));
    setWindowStartMs(from);
  }

  function resetZoomRange(): void {
    if (zoomHistory.length === 0) {
      setUseCustomRange(false);
      setCustomRangeSource(null);
      return;
    }

    const previous = zoomHistory[zoomHistory.length - 1];
    setZoomHistory((entries) => entries.slice(0, -1));
    setTimePreset(previous.timePreset);
    setWindowStartMs(previous.windowStartMs);
    setCustomFrom(previous.customFrom);
    setCustomTo(previous.customTo);
    setUseCustomRange(previous.useCustomRange);
    setCustomRangeSource(previous.customRangeSource);
  }

  function setDraftDate(field: "from" | "to", date: Date | undefined): void {
    if (!date) return;
    if (field === "from") {
      const fromStart = startOfDay(date);
      const fromEpoch = fromStart.getTime();
      setDraftFrom(toDateTimeLocal(fromEpoch));
      const currentTo = parseDateTimeLocal(draftTo);
      if (currentTo === null || currentTo <= fromEpoch) {
        setDraftTo(toDateTimeLocal(fromEpoch));
      }
      setActiveDateField("to");
      setCalendarMonth(new Date(fromEpoch));
      return;
    }
    const toEpoch = startOfDay(date).getTime();
    setDraftTo(toDateTimeLocal(toEpoch));
    setActiveDateField(null);
    setCalendarMonth(new Date(toEpoch));
  }

  function toggleExpand(nodeId: string): void {
    setExpandedNodes((previous) => {
      const next = new Set(previous);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }

  function toggleChartSeries(fileRef: string, seriesId: string): void {
    setVisibleSeries((previous) => {
      const current = previous[fileRef] || [];
      const exists = current.includes(seriesId);
      if (exists) {
        return {
          ...previous,
          [fileRef]: current.filter((item) => item !== seriesId)
        };
      }
      return {
        ...previous,
        [fileRef]: [...current, seriesId]
      };
    });
  }

  const hasKpiScorecard =
    kpiDecisionSignals.some((signal) => signal.value !== null) || kpiImportantSections.length > 0;
  function isFiniteKpiValue(value: number | null | undefined): value is number {
    return typeof value === "number" && Number.isFinite(value);
  }

  function formatSignalOverride(signal: KpiScorecardSignal, value: number, unit?: string): string {
    return formatKpiScorecardValue({
      ...signal,
      value,
      unit: unit || signal.unit
    });
  }

  function inferSignalReferenceSource(
    signal: KpiScorecardSignal,
    fallback?: KpiReferenceSource | null
  ): KpiReferenceSource | null {
    const key = (signal.sourceKey || "").toLowerCase();
    if (key.includes("business_as_usual") || key.includes("vs_bau") || key.includes("_to_bau")) {
      return "business_as_usual";
    }
    if (key.includes("baseline") || key.includes("to_baseline")) return "baseline";
    return fallback || null;
  }

  function scoreKpiScorecardComparison(
    signal: KpiScorecardSignal,
    policyValue: number | null,
    referenceValue: number | null,
    deltaValue: number | null
  ): KpiImprovementTone {
    if (signal.definition.referenceMode === "none") return signal.tone;
    if (signal.definition.valueStyle === "ratio") return signal.tone;
    if (signal.definition.toneRule === "positive-saving" || signal.definition.toneRule === "service-rate") {
      return signal.tone;
    }

    const direction = signal.definition.comparisonDirection || "neutral";
    if (direction === "neutral") return signal.tone;

    if (direction === "closer-to-zero") {
      if (!isFiniteKpiValue(policyValue) || !isFiniteKpiValue(referenceValue)) return signal.tone;
      const policyDistance = Math.abs(policyValue);
      const referenceDistance = Math.abs(referenceValue);
      if (Math.abs(policyDistance - referenceDistance) < 1e-9) return "neutral";
      return policyDistance < referenceDistance ? "better" : "worse";
    }

    if (!isFiniteKpiValue(deltaValue)) return signal.tone;
    if (Math.abs(deltaValue) < 1e-9) return "neutral";
    if (direction === "lower-is-better") return deltaValue < 0 ? "better" : "worse";
    if (direction === "higher-is-better") return deltaValue > 0 ? "better" : "worse";
    return signal.tone;
  }

  function formatKpiScorecardToneLabel(
    signal: KpiScorecardSignal,
    comparison: { tone: KpiImprovementTone; hasReference: boolean; isEqual: boolean },
    options?: { hideUnknown?: boolean }
  ): string | null {
    if (comparison.isEqual) return "Equal";

    if (signal.definition.referenceMode === "none" || !comparison.hasReference) {
      if (comparison.tone === "better") return "Good";
      if (comparison.tone === "neutral") return "OK";
      if (comparison.tone === "worse") return "!";
      return options?.hideUnknown ? null : "Unknown";
    }

    if (comparison.tone === "neutral") return null;
    return formatToneLabel(comparison.tone, options);
  }

  function resolveKpiComparison(signal: KpiScorecardSignal): {
    policyLabel: string;
    policy: string;
    reference: string;
    referenceLabel: string;
    delta: string;
    deltaLabel: string;
    hasReference: boolean;
    tone: KpiImprovementTone;
    isEqual: boolean;
  } {
    const sourceGroup = signal.sourceKey
      ? groupedKpiRows.find(
          (row) =>
            row.sourceKeys.includes(signal.sourceKey || "") ||
            row.canonicalGroupId === signal.sourceKey ||
            row.comparisonKey === signal.sourceKey
        ) || null
      : null;

    const policyFromGroup =
      sourceGroup && isFiniteKpiValue(sourceGroup.control)
        ? sourceGroup.control
        : sourceGroup && isFiniteKpiValue(sourceGroup.absolute)
          ? sourceGroup.absolute
          : sourceGroup && isFiniteKpiValue(sourceGroup.normalized)
            ? sourceGroup.normalized
            : null;

    const deltaText =
      sourceGroup && isFiniteKpiValue(sourceGroup.delta)
        ? `${formatSignalOverride(signal, sourceGroup.delta, sourceGroup.unit)}${
            isFiniteKpiValue(sourceGroup.deltaPct) ? ` (${sourceGroup.deltaPct.toFixed(1)}%)` : ""
          }`
        : signal.value !== null
          ? formatKpiScorecardValue(signal)
          : "-";

    const sourceReference = sourceGroup ? resolveKpiReferenceSource(sourceGroup) : null;
    const signalReference = inferSignalReferenceSource(signal, sourceReference);
    const referenceLabel = formatKpiReferenceLabel(signalReference);
    const sourceDelta =
      sourceGroup && isFiniteKpiValue(sourceGroup.delta)
        ? sourceGroup.delta
        : sourceGroup && isFiniteKpiValue(policyFromGroup) && isFiniteKpiValue(sourceGroup.baseline)
          ? policyFromGroup - sourceGroup.baseline
          : null;
    const isEqual =
      signal.definition.valueStyle === "ratio" && signal.value !== null
        ? Math.abs(signal.value - 1) < 1e-9
        : isFiniteKpiValue(sourceDelta)
          ? Math.abs(sourceDelta) < 1e-9
          : signal.definition.id === "cost-saving-reference" && signal.value !== null
            ? Math.abs(signal.value) < 1e-9
            : false;

    const base = {
      policyLabel: "Policy",
      policy: policyFromGroup !== null ? formatSignalOverride(signal, policyFromGroup, sourceGroup?.unit) : formatKpiScorecardValue(signal),
      reference:
        sourceGroup && isFiniteKpiValue(sourceGroup.baseline)
          ? formatSignalOverride(signal, sourceGroup.baseline, sourceGroup.unit)
          : "Not exported",
      referenceLabel,
      delta: deltaText,
      deltaLabel:
        signal.definition.id.endsWith("-reference") || signal.definition.id.includes("ratio")
          ? "Comparison"
          : signalReference
            ? `Δ vs ${referenceLabel}`
            : "Delta",
      hasReference: Boolean(sourceGroup && isFiniteKpiValue(sourceGroup.baseline)),
      tone: scoreKpiScorecardComparison(
        signal,
        policyFromGroup,
        sourceGroup && isFiniteKpiValue(sourceGroup.baseline) ? sourceGroup.baseline : null,
        sourceDelta
      ),
      isEqual
    };

    if (signal.definition.referenceMode === "none") {
      return {
        ...base,
        reference: "Not compared",
        referenceLabel: "Reference",
        delta: "-",
        deltaLabel: "Comparison",
        hasReference: false,
        tone: signal.tone,
        isEqual: false
      };
    }

    if (signal.definition.id === "cost-saving-reference") {
      const costReferenceSource = inferSignalReferenceSource(signal, base.hasReference ? sourceReference : null);
      const costReferenceLabel = formatKpiReferenceLabel(costReferenceSource);
      return {
        policyLabel: "Policy",
        policy: kpiCostContextSignal.value !== null ? formatKpiScorecardValue(kpiCostContextSignal) : base.policy,
        reference: kpiReferenceCostContextSignal
          ? formatKpiScorecardValue(kpiReferenceCostContextSignal)
          : base.reference,
        referenceLabel: `${costReferenceLabel} total`,
        delta: signal.value !== null ? formatKpiScorecardValue(signal) : "-",
        deltaLabel: `Saving vs ${costReferenceLabel}`,
        hasReference: Boolean(kpiReferenceCostContextSignal || base.hasReference),
        tone: signal.tone,
        isEqual
      };
    }

    if (signal.definition.valueStyle === "ratio" && signal.value !== null) {
      const ratioReferenceLabel = formatKpiReferenceLabel(signalReference);
      const ratioDelta = (signal.value - 1) * 100;
      const ratioDeltaLabel = `${ratioDelta > 0 ? "+" : ""}${ratioDelta.toFixed(Math.abs(ratioDelta) >= 10 ? 1 : 2)}%`;
      return {
        ...base,
        policyLabel: "Ratio",
        policy: formatKpiScorecardValue(signal),
        reference: "1x",
        referenceLabel: `${ratioReferenceLabel} parity`,
        delta: ratioDeltaLabel,
        deltaLabel: "Δ vs parity",
        hasReference: true,
        tone: signal.tone,
        isEqual
      };
    }

    return base;
  }

  const kpiScorecardContent = hasKpiScorecard ? (
    <>
      <section className="kpi-priority-board panel">
        <header className="kpi-section-header">
          <div>
            <h3>Decision scorecard</h3>
            <small>
              {selectedKpiScope?.label || "Job result"} · cost, EV service, battery behaviour, grid safety and solar use
            </small>
          </div>
        </header>
        <div className="kpi-priority-grid">
          {kpiDecisionSignals.map((signal) => {
            const comparison = resolveKpiComparison(signal);
            const toneLabel = formatKpiScorecardToneLabel(signal, comparison, { hideUnknown: true });
            const showComparisonContext = signal.definition.referenceMode !== "none";
            return (
              <article
                key={signal.definition.id}
                className={`kpi-priority-tile tone-${comparison.tone}${signal.value === null ? " is-missing" : ""}`}
              >
                <header>
                  <span className="kpi-title-with-help">
                    <small>{signal.definition.title}</small>
                    {signal.definition.tooltip ? (
                      <button type="button" className="kpi-help" aria-label={`About ${signal.definition.title}`}>
                        <Info size={12} />
                        <span role="tooltip" className="kpi-help-tooltip">
                          <strong>{signal.definition.title}</strong>
                          <small>{signal.definition.tooltip}</small>
                        </span>
                      </button>
                    ) : null}
                  </span>
                  {toneLabel ? <span className={`kpi-tone kpi-tone-${comparison.tone}`}>{toneLabel}</span> : null}
                </header>
                <strong>{formatKpiScorecardValue(signal)}</strong>
                {showComparisonContext ? (
                  <dl className="kpi-priority-context">
                    <div>
                      <dt>{comparison.policyLabel}</dt>
                      <dd>{comparison.policy}</dd>
                    </div>
                    <div className={comparison.hasReference ? "" : "is-missing"}>
                      <dt>{comparison.referenceLabel}</dt>
                      <dd>{comparison.reference}</dd>
                    </div>
                  </dl>
                ) : null}
                <p>{signal.definition.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      {kpiImportantSections.length > 0 ? (
        <section className="kpi-focus-sections">
          {kpiImportantSections.map((section) => (
            <article key={section.id} className={`panel kpi-focus-section is-${section.id}`}>
              <header className="kpi-section-header">
                <div>
                  <h3>{section.title}</h3>
                  <small>{section.subtitle}</small>
                </div>
                <span className="kpi-family-pill">
                  {section.reportedCount}/{section.signals.length} reported
                </span>
              </header>
              <div className="kpi-focus-list">
                {section.signals.map((signal) => {
                  const comparison = resolveKpiComparison(signal);
                  const toneLabel = formatKpiScorecardToneLabel(signal, comparison, { hideUnknown: true });
                  const showComparisonContext = signal.definition.referenceMode !== "none";
                  const showTrailingHelp = signal.definition.id === "v2g-export" && Boolean(signal.definition.tooltip);
                  return (
                    <div
                      key={`${section.id}:${signal.definition.id}`}
                      className={`kpi-focus-row tone-${comparison.tone}${showComparisonContext ? "" : " is-absolute"}${signal.value === null ? " is-missing" : ""}`}
                    >
                      <div className="kpi-focus-row-main">
                        <span className="kpi-focus-title">
                          <strong>{signal.definition.title}</strong>
                          {signal.definition.tooltip ? (
                            <button type="button" className="kpi-help" aria-label={`About ${signal.definition.title}`}>
                              <Info size={12} />
                              <span role="tooltip" className="kpi-help-tooltip">
                                <strong>{signal.definition.title}</strong>
                                <small>{signal.definition.tooltip}</small>
                              </span>
                            </button>
                          ) : null}
                        </span>
                        <small>{signal.definition.description}</small>
                      </div>
                      {showComparisonContext ? (
                        <>
                          <div className="kpi-compare-cell">
                            <small>{comparison.policyLabel}</small>
                            <strong>{comparison.policy}</strong>
                          </div>
                          <div className={`kpi-compare-cell ${comparison.hasReference ? "" : "is-missing"}`}>
                            <small>{comparison.referenceLabel}</small>
                            <strong>{comparison.reference}</strong>
                          </div>
                          <div className="kpi-compare-cell">
                            <small>{comparison.deltaLabel}</small>
                            <strong>{comparison.delta}</strong>
                          </div>
                        </>
                      ) : (
                        <div className="kpi-compare-cell kpi-final-cell">
                          <small>Value</small>
                          <strong>{formatKpiScorecardValue(signal)}</strong>
                        </div>
                      )}
                      <div className="kpi-focus-row-value">
                        {toneLabel ? <span className={`kpi-tone kpi-tone-${comparison.tone}`}>{toneLabel}</span> : null}
                        {showTrailingHelp ? (
                          <button type="button" className="kpi-help" aria-label={`About ${signal.definition.title}`}>
                            <Info size={12} />
                            <span role="tooltip" className="kpi-help-tooltip">
                              <strong>{signal.definition.title}</strong>
                              <small>{signal.definition.tooltip}</small>
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </section>
      ) : null}
    </>
  ) : null;

  return (
    <div className={`page job-detail-page${activeTab === "kpis" ? " is-kpis-tab" : ""}`}>
      <h1 className="sr-only">{jobId}</h1>

      <div className="job-subnav-row">
        <nav className="job-subnav" aria-label="Job detail navigation">
          {DETAIL_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`job-subtab${activeTab === tab ? " is-active" : ""}`}
              onClick={() => setTab(tab)}
            >
              {tab === "kpis" ? "KPIs" : tab === "deploy" ? "Model artifacts" : tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </nav>
        <div className="job-subnav-actions">
          <Button variant="ghost" iconLeft={<ArrowLeft size={14} />} onClick={() => navigate(backTarget)}>
            Back to Jobs
          </Button>
        </div>
      </div>

      {isLoading ? (
        <section className="datasets-loader-preview">
          <EVChargingLoader label="Loading job details..." />
        </section>
      ) : null}
      {!isLoading && (statusQuery.isError || infoQuery.isError || resultError) ? (
        <EmptyState
          title="Could not load job details"
          message="Please retry from the Jobs page or check orchestrator connectivity."
          action={
            <Button variant="secondary" onClick={() => navigate(backTarget)}>
              Back to Jobs
            </Button>
          }
        />
      ) : null}

      {!isLoading && !statusQuery.isError && !infoQuery.isError && !resultError ? (
        <section className="job-detail-body">
          {activeTab === "overview" ? (
            <section className="panel job-overview-shell">
              <header className="job-overview-hero">
                <div className="ai-job-identity">
                <span className="ai-ceramic-compute" aria-hidden="true" />
                <div className="job-overview-title-block">
                  <small className="job-overview-kicker">Training job</small>
                  <h2>{overviewJobName}</h2>
                  <small className="job-overview-jobid">{jobId}</small>
                </div>
                </div>
                <div className="job-overview-hero-status">
                  <StatusPill status={displayStatus} />
                  <small className="jobs-meta">Last update: {formatDateTime(updatedAt)}</small>
                  <div className="job-overview-hero-actions">
                    <Button
                      variant="secondary"
                      iconLeft={<FileText size={14} />}
                      onClick={() => {
                        setOverviewLogsDownloadError(null);
                        setOverviewLogsOpen(true);
                      }}
                    >
                      Open Logs
                    </Button>
                    {mlflowUrl ? (
                      <a className="btn btn-ghost btn-md" href={mlflowUrl} target="_blank" rel="noreferrer">
                        <span className="btn-icon">
                          <ExternalLink size={14} />
                        </span>
                        <span>MLflow</span>
                      </a>
                    ) : null}
                  </div>
                </div>
              </header>

              {(isCompleted || isRecoveringResults) && (
                <section className="job-results-overview" aria-labelledby="job-results-title">
                  <header className="job-results-header">
                    <div>
                      <h3 id="job-results-title">Results</h3>
                      <p className="jobs-meta">
                        {isRecoveringResults
                          ? "Recovering result files"
                          : hasResultFiles || overviewKpis.length > 0
                            ? "Results available"
                            : "Execution complete. Open an output to check availability."}
                        {hasResultFiles && Boolean(resultStorage?.installed.file_count) &&
                          ` · ${resultStorage?.installed.file_count} files`}
                      </p>
                    </div>
                    {isCompleted && (
                      <div className="job-results-links">
                        <Button variant="primary" size="sm" aria-expanded={wantsOverviewKpis}
                          onClick={() => setOverviewKpiJobId(wantsOverviewKpis ? null : jobId || null)}>
                          {wantsOverviewKpis ? "Hide KPI summary" : "Show KPI summary"}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setTab("kpis")}>All KPIs</Button>
                        <Button variant="secondary" size="sm" onClick={() => setTab("timeseries")}>Series and exports</Button>
                        <Button variant="secondary" size="sm" onClick={() => setTab("deploy")}>Open model files</Button>
                      </div>
                    )}
                  </header>
                  {isCompleted && wantsOverviewKpis && (
                    overviewKpisLoading && !overviewKpisError ? <p role="status">Loading KPI summary…</p>
                      : overviewKpisError ? <p role="alert">Could not load the KPI summary.</p>
                        : overviewKpis.length > 0 ? (
                          <dl className="job-results-summary" aria-label={`KPI summary · ${selectedKpiScope?.label || "Job result"}`}>
                            {overviewKpis.map((signal) => (
                              <div key={signal.definition.id}>
                                <dt>{signal.definition.title}</dt>
                                <dd>{formatKpiScorecardValue(signal)}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : <p className="jobs-meta">No headline KPIs were found. Open All KPIs to see the available metrics.</p>
                  )}
                </section>
              )}

              <section className="job-overview-metrics">
                <article className="job-overview-metric">
                  <small>Submitted by</small>
                  <strong>{submittedBy}</strong>
                </article>
                <article className="job-overview-metric">
                  <small>Target host</small>
                  <strong>{formatHostName(targetHost)}</strong>
                </article>
                <article className="job-overview-metric">
                  <small>Run duration</small>
                  <strong>{formatDurationSeconds(runDurationSeconds)}</strong>
                </article>
                <article className="job-overview-metric">
                  <small>Queue wait</small>
                  <strong>{formatDurationSeconds(queueWaitSeconds)}</strong>
                </article>
                <article className="job-overview-metric is-progress">
                  <div className="job-overview-progress-head">
                    <small>Progress</small>
                    <strong>{progressPercent === null ? "-" : `${Math.round(progressPercent)}%`}</strong>
                  </div>
                  <div className="progress-track is-thin">
                    <div className="progress-fill" style={{ width: `${progressPercent ?? 0}%` }} />
                  </div>
                </article>
              </section>

              <section className="job-overview-columns">
                <div className="job-overview-column">
                  <JobProvenance jobId={jobId} status={displayStatus} />
                  <article className="job-overview-section">
                    <header>
                      <h3>Identification</h3>
                    </header>
                    <dl className="job-overview-list">
                      <div>
                        <dt>Experiment name</dt>
                        <dd>{experimentName}</dd>
                      </div>
                      <div>
                        <dt>Run name</dt>
                        <dd>{runName}</dd>
                      </div>
                      <div>
                        <dt>Job ID</dt>
                        <dd>{jobId}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>{displayStatus}</dd>
                      </div>
                    </dl>
                  </article>

                  <article className="job-overview-section">
                    <header>
                      <h3>Runtime & Compute</h3>
                    </header>
                    <dl className="job-overview-list">
                      <div>
                        <dt>Image</dt>
                        <dd>{imageName || "-"}</dd>
                      </div>
                      {imageTag && (
                        <div>
                          <dt>Image tag</dt>
                          <dd>{imageTag}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Host</dt>
                        <dd>{formatHostName(targetHost)}</dd>
                      </div>
                      <div>
                        <dt>Profile</dt>
                        <dd>{computeProfile || "-"}</dd>
                      </div>
                      <div>
                        <dt>Partition</dt>
                        <dd>{deucalionPartition || "-"}</dd>
                      </div>
                      <div>
                        <dt>Account</dt>
                        <dd>{deucalionAccount || "-"}</dd>
                      </div>
                      <div>
                        <dt>Command mode</dt>
                        <dd>{deucalionCommandMode || "-"}</dd>
                      </div>
                      <div>
                        <dt>CPUs / task</dt>
                        <dd>{cpusPerTaskLabel}</dd>
                      </div>
                      <div>
                        <dt>Memory / task</dt>
                        <dd>{memPerTaskLabel}</dd>
                      </div>
                      <div>
                        <dt>GPUs / task</dt>
                        <dd>{gpusPerTaskLabel}</dd>
                      </div>
                    </dl>
                  </article>

                  {resultStorage ? (
                    <article className="job-overview-section">
                      <header>
                        <h3>Result Storage</h3>
                      </header>
                      <dl className="job-overview-list job-storage-list">
                        <div>
                          <dt>Transferred archive</dt>
                          <dd>{formatStorageBytes(resultStorage.transfer.bytes)}</dd>
                        </div>
                        <div>
                          <dt>Installed total</dt>
                          <dd>{formatStorageBytes(resultStorage.installed.bytes)}</dd>
                        </div>
                        <div>
                          <dt>KPIs</dt>
                          <dd>{formatStorageCategory(storageCategories.kpis)}</dd>
                        </div>
                        <div>
                          <dt>Time series</dt>
                          <dd>{formatStorageCategory(storageCategories.timeseries)}</dd>
                        </div>
                        <div>
                          <dt>Checkpoints</dt>
                          <dd>{formatStorageCategory(storageCategories.checkpoints)}</dd>
                        </div>
                        <div>
                          <dt>Logs</dt>
                          <dd>{formatStorageCategory(storageCategories.logs)}</dd>
                        </div>
                        <div>
                          <dt>Other</dt>
                          <dd>{formatStorageCategory(storageCategories.other)}</dd>
                        </div>
                      </dl>
                    </article>
                  ) : null}
                </div>

                <div className="job-overview-column">
                  <article className="job-overview-section">
                    <header>
                      <h3>Timeline & Durations</h3>
                    </header>
                    <dl className="job-overview-list">
                      <div>
                        <dt>Submitted at</dt>
                        <dd>{formatDateTime(submittedAt)}</dd>
                      </div>
                      <div>
                        <dt>Queued at</dt>
                        <dd>{formatDateTime(queuedAt)}</dd>
                      </div>
                      <div>
                        <dt>Started at</dt>
                        <dd>{formatDateTime(startedAt)}</dd>
                      </div>
                      <div>
                        <dt>Finished at</dt>
                        <dd>{formatDateTime(finishedAt)}</dd>
                      </div>
                      <div>
                        <dt>Queue wait</dt>
                        <dd>{formatDurationSeconds(queueWaitSeconds)}</dd>
                      </div>
                      {gpuTiming && (
                        <div>
                          <dt>Union GPU</dt>
                          <dd>{gpuTiming}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Total elapsed</dt>
                        <dd>{formatDurationSeconds(totalDurationSeconds)}</dd>
                      </div>
                    </dl>
                  </article>

                  <article className="job-overview-section">
                    <header>
                      <h3>Configurations</h3>
                    </header>
                    <div className="jobs-config-cell job-overview-config-links">
                      {canOpenResolvedConfig ? (
                        <strong>
                          <button
                            type="button"
                            className="btn-link jobs-config-link"
                            onClick={() => openResolvedConfigPreview()}
                            title="Preview resolved config"
                          >
                            {resolvedConfigLabel}
                          </button>
                        </strong>
                      ) : null}
                      {baseConfigPath ? (
                        <small>
                          {canOpenResolvedConfig ? "Based on " : ""}
                          <button
                            type="button"
                            className="btn-link jobs-config-link"
                            onClick={() => openBaseConfigPreview(baseConfigPath)}
                            title="Preview experiment config"
                          >
                            {baseConfigLabel}
                          </button>
                        </small>
                      ) : null}
                      {!canOpenResolvedConfig && !baseConfigPath ? <small className="jobs-meta">-</small> : null}
                    </div>
                  </article>

                  <article className="job-overview-section jobs-email-history">
                    <header>
                      <h3>Email notifications</h3>
                    </header>
                    {lastEmailNotification ? (
                      <dl className="job-overview-list">
                        <div>
                          <dt>Last outcome</dt>
                          <dd>{emailOutcomeLabel(lastEmailNotification)}</dd>
                        </div>
                        <div>
                          <dt>Recipients</dt>
                          <dd>{emailRecipientsLabel(lastEmailNotification)}</dd>
                        </div>
                        <div>
                          <dt>Attempted at</dt>
                          <dd>{lastEmailNotification.attempted_at ? formatDateTime(lastEmailNotification.attempted_at) : "-"}</dd>
                        </div>
                        <div>
                          <dt>RabbitMQ</dt>
                          <dd>{lastEmailRabbitTarget}</dd>
                        </div>
                      </dl>
                    ) : null}

                    {emailHistory.length > 0 ? (
                      <div className="jobs-email-history-list">
                        {emailHistory
                          .slice()
                          .reverse()
                          .map((entry, index) => (
                            <article
                              key={`${entry.attempted_at || "email"}-${index}`}
                              className={`jobs-email-history-item ${emailOutcomeClass(entry)}`}
                            >
                              <div className="jobs-email-history-main">
                                <strong>{emailOutcomeLabel(entry)}</strong>
                                <span>{emailRecipientsLabel(entry)}</span>
                              </div>
                              <small className="jobs-meta">
                                {entry.status || "-"} - {entry.attempted_at ? formatDateTime(entry.attempted_at) : "-"}
                              </small>
                              {entry.subject ? <small className="jobs-meta">{entry.subject}</small> : null}
                              {entry.error ? <small className="jobs-meta is-danger">{entry.error}</small> : null}
                            </article>
                          ))}
                      </div>
                    ) : (
                      <p className="jobs-meta">No email notification attempts recorded for this job.</p>
                    )}
                  </article>
                </div>
              </section>

              {jobDescription ? (
                <article className="job-overview-description">
                  <h4>Description</h4>
                  <p>{jobDescription}</p>
                </article>
              ) : null}

              <details className="job-overview-raw">
                <summary>Raw metadata</summary>
                <pre className="json-view compact">{JSON.stringify(infoQuery.data || {}, null, 2)}</pre>
              </details>
            </section>
          ) : null}

          {activeTab === "timeseries" ? (
            <section className="panel timeseries-workspace">
              {!isCompleted ? (
                <EmptyState
                  title="Timeseries available after completion"
                  message="This job is not completed yet, so final result series are not available."
                />
              ) : resultsLoading ? (
                <section className="datasets-loader-preview">
                  <EVChargingLoader label="Loading simulation index..." />
                </section>
              ) : simulationIndexQuery.isError ? (
                <EmptyState
                  title="Could not load simulation files"
                  message="Failed to load simulation-data index from the Job Orchestrator."
                />
              ) : !simulationTree ? (
                <EmptyState
                  title="No simulation data files"
                  message="No CSV files were found in the selected simulation-data session."
                />
              ) : (
                <>
                  <section className="timeseries-toolbar panel">
                    <div className="timeseries-toolbar-left">
                      <div className="segmented-row">
                        {(["1h", "6h", "24h", "7d", "30d", "all"] as TimePreset[]).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`segment-btn${timePreset === preset ? " is-active" : ""}`}
                            onClick={() => {
                              setTimePreset(preset);
                              setUseCustomRange(false);
                              setCustomRangeSource(null);
                              let nextRangeStart: number | null = null;
                              let nextRangeEnd: number | null = null;
                              if (maxEpoch !== null && minEpoch !== null) {
                                const duration = preset === "all" ? null : TIME_PRESET_MS[preset];
                                const baseStart =
                                  customRangeStart ?? presetRangeStart ?? alignPresetWindowStart(minEpoch, timePreset);
                                if (duration === null) {
                                  nextRangeStart = minEpoch;
                                  nextRangeEnd = maxEpoch;
                                  setWindowStartMs(minEpoch);
                                  setCustomFrom(toDateTimeLocal(minEpoch));
                                  setCustomTo(toDateTimeLocal(maxEpoch));
                                } else {
                                  const maxStart = Math.max(minEpoch, maxEpoch - duration);
                                  const nextStart = Math.min(
                                    maxStart,
                                    Math.max(minEpoch, alignPresetWindowStart(baseStart, preset))
                                  );
                                  const nextEnd = Math.min(maxEpoch, nextStart + duration);
                                  nextRangeStart = nextStart;
                                  nextRangeEnd = nextEnd;
                                  setWindowStartMs(nextStart);
                                  setCustomFrom(toDateTimeLocal(nextStart));
                                  setCustomTo(toDateTimeLocal(nextEnd));
                                }
                              }
                              const nextMinGranularity = resolveMinimumGranularityMs({
                                timePreset: preset,
                                useCustomRange: false,
                                rangeStart: nextRangeStart,
                                rangeEnd: nextRangeEnd,
                                sourceResolutionMs
                              });
                              setSelectedGranularityMs(nextMinGranularity);
                            }}
                          >
                            {preset === "all" ? "All" : preset}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="segment-btn segment-icon-btn"
                          onClick={() => shiftPresetWindow(-1)}
                          disabled={!canMoveBackward}
                          title="Previous window"
                        >
                          <ChevronLeft size={14} />
                        </button>
                        <button
                          type="button"
                          className="segment-btn segment-icon-btn"
                          onClick={() => shiftPresetWindow(1)}
                          disabled={!canMoveForward}
                          title="Next window"
                        >
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="timeseries-toolbar-right">
                      {useCustomRange && customRangeSource === "zoom" ? (
                        <button
                          type="button"
                          className="segment-btn"
                          onClick={() => {
                            setUseCustomRange(false);
                            setCustomRangeSource(null);
                          }}
                          title="Reset zoom to current preset window"
                        >
                          Reset Zoom
                        </button>
                      ) : null}
                      <div className="segmented-row timeseries-granularity-row" role="group" aria-label="Granularity">
                        <span className="timeseries-granularity-label">Granularity</span>
                        {granularityOptions.map((option) => (
                          <button
                            key={option.label}
                            type="button"
                            className={`segment-btn${selectedGranularityMs === option.ms ? " is-active" : ""}`}
                            disabled={!option.enabled}
                            onClick={() => setSelectedGranularityMs(option.ms)}
                            title={
                              option.enabled
                                ? `Show data with ${option.label} buckets`
                                : `Unavailable for current range/data resolution`
                            }
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`timeseries-range-trigger${rangePopoverOpen ? " is-open" : ""}`}
                        onClick={() =>
                          setRangePopoverOpen((previous) => {
                            const next = !previous;
                            if (next && activeDateField === null) setActiveDateField("from");
                            if (!next) setActiveDateField(null);
                            return next;
                          })
                        }
                        title="Adjust custom range"
                      >
                        <CalendarDays size={15} />
                        <span className="timeseries-range-trigger-copy">
                          <small>Custom range</small>
                          <strong>{formatRangeSummary(effectiveDisplayRangeStart, effectiveDisplayRangeEnd)}</strong>
                        </span>
                        <ChevronDown size={14} />
                      </button>

                      {rangePopoverOpen ? (
                        <div className="timeseries-range-popover panel">
                          <div className="timeseries-range-head">
                            <div>
                              <strong>Select date range</strong>
                              <small>Choose a start and end date/time for the visible window.</small>
                            </div>
                            <span className="timeseries-range-hint">
                              <span className="timeseries-range-hint-dot" />
                              Days with data
                            </span>
                          </div>
                          <div className="timeseries-date-row">
                            <div className="timeseries-date-field">
                              <span>From</span>
                              <button
                                type="button"
                                className={`timeseries-date-trigger${activeDateField === "from" ? " is-active" : ""}`}
                                onClick={() =>
                                  setActiveDateField((previous) => (previous === "from" ? null : "from"))
                                }
                              >
                                {draftFromDate ? formatPickerDay(draftFromDate) : "Select date"}
                              </button>
                              <TimeInput24
                                value={extractTimePart(draftFrom)}
                                ariaLabel="From time"
                                onChange={(nextTime) => {
                                  const base = draftFromDate ?? new Date();
                                  setDraftFrom(applyDateAndTime(base, nextTime));
                                }}
                              />
                            </div>

                            <div className="timeseries-date-field">
                              <span>To</span>
                              <button
                                type="button"
                                className={`timeseries-date-trigger${activeDateField === "to" ? " is-active" : ""}`}
                                onClick={() => setActiveDateField((previous) => (previous === "to" ? null : "to"))}
                              >
                                {draftToDate ? formatPickerDay(draftToDate) : "Select date"}
                              </button>
                              <TimeInput24
                                value={extractTimePart(draftTo, "00:00")}
                                ariaLabel="To time"
                                onChange={(nextTime) => {
                                  const base = draftToDate ?? draftFromDate ?? new Date();
                                  setDraftTo(applyDateAndTime(base, nextTime));
                                }}
                              />
                            </div>
                          </div>
                          {activeDateField ? (
                            <div className="timeseries-mini-calendar">
                              <DayPicker
                                className="timeseries-daypicker"
                                mode="single"
                                numberOfMonths={1}
                                showOutsideDays
                                month={calendarMonth}
                                onMonthChange={setCalendarMonth}
                                selected={activeDateField === "from" ? draftFromDate : draftToDate}
                                onSelect={(date) => {
                                  setDraftDate(activeDateField, date);
                                }}
                                disabled={(date) => !daysWithData.has(formatIsoDay(date))}
                                modifiers={{
                                  hasData: (date) => daysWithData.has(formatIsoDay(date))
                                }}
                                modifiersClassNames={{
                                  hasData: "rdp-day_has-data"
                                }}
                              />
                            </div>
                          ) : null}
                          <div className="timeseries-range-actions">
                            <button
                              type="button"
                              className="segment-btn"
                              onClick={() => {
                                setActiveDateField(null);
                                setRangePopoverOpen(false);
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="segment-btn is-primary"
                              onClick={() => {
                                const nextStart = parseDateTimeLocal(draftFrom);
                                const nextEndRaw = parseDateTimeLocal(draftTo);
                                const nextEnd = resolveInclusiveCustomEnd(nextStart, nextEndRaw);
                                if (nextStart === null || nextEnd === null || nextEnd <= nextStart) return;
                                setCustomFrom(draftFrom);
                                setCustomTo(draftTo);
                                setUseCustomRange(true);
                                setCustomRangeSource("picker");
                                setWindowStartMs(nextStart);
                                setActiveDateField(null);
                                setRangePopoverOpen(false);
                              }}
                            >
                              Apply
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </section>

                  <div className="timeseries-layout">
                    <TimeseriesTree
                      root={simulationTree}
                      communityLabel={communityLabel}
                      helpText="Tip: Ctrl/Cmd (or Shift) + click on two buildings to compare side by side."
                      isCommunityActive={selectedNodeId === "__community__"}
                      selectedId={selectedNodeId}
                      selectedBuildingIds={new Set(selectedBuildingNodeIds)}
                      selectedAssetIds={new Set(selectedAssetNodeIds)}
                      expanded={expandedNodes}
                      onSelectCommunity={selectCommunityContext}
                      onSelect={handleTreeSelect}
                      onToggle={toggleExpand}
                    />

                    <section className="timeseries-main">
                      {timeseriesQuery.isLoading ? (
                        <section className="datasets-loader-preview">
                          <EVChargingLoader label="Loading timeseries CSV files..." />
                        </section>
                      ) : timeseriesBundles.length === 0 ? (
                        <EmptyState
                          title="No timeseries data"
                          message="The selected entity has no usable series for the current range."
                        />
                      ) : (
                        <div
                          className={`sim-chart-grid${isCommunityMode ? " is-community" : ""}${
                            isBuildingCompareMode ? " is-compare" : ""
                          }`}
                        >
                          {timeseriesBundles.map((bundle, index) => (
                            <TimeseriesChart
                              key={bundle.fileRef}
                              title={bundle.title}
                              series={bundle.series}
                              chargerActivitySamples={bundle.chargerActivity?.samples}
                              visibleSeriesIds={visibleSeries[bundle.fileRef] || []}
                              onToggleSeries={(seriesId) => toggleChartSeries(bundle.fileRef, seriesId)}
                              rangeStart={chartRangeStart}
                              rangeEnd={chartRangeEnd}
                              granularityMs={selectedGranularityMs}
                              xTicks={axisTicks}
                              xTickStepMs={axisTickStepMs}
                              onZoomCommit={handleZoomCommit}
                              onZoomReset={resetZoomRange}
                              isPrimary={isCommunityMode && index === 0}
                              isWide={
                                !isBuildingCompareMode &&
                                (isCommunityMode
                                  ? index === 1
                                  : isPrimaryEntityFileRef(bundle.fileRef))
                              }
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                </>
              )}
            </section>
          ) : null}

          {activeTab === "kpis" ? (
            <section className="panel job-kpis-panel">
              <h2>KPIs</h2>
              {!isCompleted ? (
                <EmptyState
                  title="KPIs available after completion"
                  message="This job is still running or queued."
                />
              ) : resultsLoading ? (
                <section className="datasets-loader-preview">
                  <EVChargingLoader label="Loading KPI index..." />
                </section>
              ) : simulationIndexQuery.isError || kpiCsvQuery.isError ? (
                <EmptyState title="Could not load KPIs" message="Please retry or check orchestrator connectivity." />
              ) : kpiCsvQuery.isLoading && kpiFilePath ? (
                <section className="datasets-loader-preview">
                  <EVChargingLoader label="Loading KPI file..." />
                </section>
              ) : kpiRows.length > 0 && kpiScopes.length > 0 ? (
                <div className="kpi-layout">
                  <TimeseriesTree
                    root={kpiTreeRoot}
                    communityLabel={kpiCommunityLabel}
                    helpText="Select a KPI scope. Buildings are single-level entries with no nested entities."
                    isCommunityActive={selectedKpiScopeId === "community"}
                    selectedId={selectedKpiScopeId === "community" ? "__community__" : selectedKpiScopeId}
                    selectedBuildingIds={new Set()}
                    selectedAssetIds={new Set()}
                    expanded={new Set()}
                    onSelectCommunity={() => setSelectedKpiScopeId("community")}
                    onSelect={(id) => setSelectedKpiScopeId(id)}
                    onToggle={() => {}}
	                  />

	                  <section className="kpi-main">
	                    {kpiScorecardContent}

	                    <section ref={kpiDrilldownRef} className={`panel kpi-drilldown-panel${kpiDrilldownOpen ? " is-open" : ""}`}>
	                      <button
	                        type="button"
	                        className="kpi-drilldown-summary"
	                        aria-expanded={kpiDrilldownOpen}
	                        onClick={toggleKpiDrilldown}
	                      >
	                        <span>
	                          <strong>All KPI drill-down</strong>
	                          <small>Complete grouped KPI table for the selected scope.</small>
	                        </span>
	                        <span className="kpi-family-pill">{visibleKpiGroupRows.length} KPIs</span>
	                      </button>
	                      {kpiDrilldownOpen ? (
	                        <div className="kpi-drilldown-body">
	                        <section className="kpi-toolbar kpi-drilldown-toolbar">
	                          <div className="kpi-toolbar-main">
	                            <label className="kpi-filter">
	                              <select
	                                aria-label="Filter KPI family"
	                                value={kpiFamilyFilter}
	                                onChange={(event) => setKpiFamilyFilter(event.target.value as KpiFamily | "all")}
	                              >
	                                <option value="all">All families</option>
	                                {kpiFamilyOptions.map((option) => (
	                                  <option key={option} value={option}>
	                                    {formatKpiFamilyLabel(option)}
	                                  </option>
	                                ))}
	                              </select>
	                            </label>
	                            <label className="checkbox-inline kpi-toggle-chip">
	                              <input
	                                type="checkbox"
	                                checked={showKpiNa}
	                                onChange={(event) => setShowKpiNa(event.target.checked)}
	                              />
	                              <span>Show N/A</span>
	                            </label>
	                          </div>
	                          <div className="kpi-toolbar-main kpi-toolbar-main--stretch">
	                            <label className="search-inline kpi-search">
	                              <input
	                                value={kpiSearch}
	                                onChange={(event) => setKpiSearch(event.target.value)}
	                                placeholder="Search KPI..."
	                              />
	                            </label>
	                          </div>
	                        </section>
	                        {visibleKpiGroupRows.length === 0 ? (
	                          <EmptyState
	                            title="No KPIs in selected scope"
	                            message="Try another scope, family filter, search term, or enable Show N/A."
	                          />
	                        ) : (
	                          kpiSemanticSections.map((familySection) => {
	                            const FamilyIcon = resolveFamilyIcon(familySection.family);
	                            return (
	                        <details key={familySection.family} className="kpi-family-panel">
	                          <summary className="kpi-family-summary">
	                            <span className="kpi-family-heading">
                              <span className={`kpi-family-icon family-${familySection.family}`}>
                                <FamilyIcon size={14} />
                              </span>
                              <span>
                                <strong>{familySection.familyLabel}</strong>
                                <small>{familySection.subfamilies.length} subfamily group(s)</small>
                              </span>
                            </span>
                            <span className="kpi-family-pill">{familySection.subfamilies.length} groups</span>
                          </summary>

                          <div className="kpi-family-body">
                            <div className="kpi-subfamily-stack">
                              {familySection.subfamilies.map((subfamily) => (
                                <details key={`${familySection.family}:${subfamily.subfamilyKey}`} className="kpi-subfamily-accordion">
                                  <summary>
                                    <strong>{subfamily.subfamilyLabel}</strong>
                                    <small>{subfamily.rows.length} KPI(s)</small>
                                  </summary>
                                  <div className="job-kpi-table-wrap kpi-list-wrap">
                                    <table className="table">
                                      <thead>
                                        <tr>
                                          <th>KPI</th>
                                          <th>Control</th>
                                          <th>Reference</th>
                                          <th>Delta</th>
                                          <th>Delta %</th>
                                          <th>Primary</th>
                                          <th>Tone</th>
                                          <th>Unit</th>
                                          <th>Entity breakdown</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {subfamily.rows.map((row) => {
                                          const tone = scoreKpiGroupTone(row);
                                          const toneLabel = formatToneLabel(tone, { hideUnknown: true });
                                          const primary = pickPrimaryValueForGroup(row);
                                          const isNa = !isKpiGroupUsed(row);
                                          const breakdown =
                                            row.breakdown.control.length > 0
                                              ? row.breakdown.control
                                              : row.breakdown.absolute.length > 0
                                                ? row.breakdown.absolute
                                                : row.breakdown.baseline.length > 0
                                                  ? row.breakdown.baseline
                                                  : row.breakdown.delta.length > 0
                                                    ? row.breakdown.delta
                                                    : row.breakdown.normalized;
                                          return (
                                            <tr key={`row:${row.comparisonKey}`} className={isNa ? "kpi-row-na" : ""}>
                                              <td>
                                                <div className="kpi-row-label">
                                                  <span>
                                                    {row.label}
                                                    <small className="kpi-row-meta">{row.canonicalGroupId}</small>
                                                  </span>
                                                  <button type="button" className="kpi-help" aria-label={`About ${row.label}`}>
                                                    <Info size={12} />
                                                    <span role="tooltip" className="kpi-help-tooltip">
                                                      <strong>{row.label}</strong>
                                                      <small>{row.tooltip.shortDescription}</small>
                                                      <small>{row.tooltip.formulaShort}</small>
                                                    </span>
                                                  </button>
                                                </div>
                                              </td>
                                              <td>{formatNumber(row.control)}</td>
                                              <td>
                                                <strong>{formatNumber(row.baseline)}</strong>
                                                <small className="job-compare-secondary">
                                                  {formatKpiReferenceLabel(resolveKpiReferenceSource(row))}
                                                </small>
                                              </td>
                                              <td className={tone === "better" ? "kpi-delta-better" : tone === "worse" ? "kpi-delta-worse" : ""}>
                                                {formatNumber(row.delta)}
                                              </td>
                                              <td className={tone === "better" ? "kpi-delta-better" : tone === "worse" ? "kpi-delta-worse" : ""}>
                                                {row.deltaPct === null ? "N/A" : `${row.deltaPct.toFixed(2)}%`}
                                              </td>
                                              <td>{formatNumber(primary)}</td>
                                              <td>
                                                {toneLabel ? (
                                                  <span className={`kpi-tone kpi-tone-${tone}`}>{toneLabel}</span>
                                                ) : (
                                                  <span className="kpi-tone-empty">-</span>
                                                )}
                                                {isNa ? <span className="kpi-na-pill">N/A</span> : null}
                                              </td>
                                              <td>{row.unit || "-"}</td>
                                              <td>
                                                <div className="kpi-breakdown-inline">
                                                  {breakdown.map((entry) => (
                                                    <span key={`${row.comparisonKey}:${entry.entity}`}>
                                                      {entry.entity}: {formatNumber(entry.value)}
                                                    </span>
                                                  ))}
                                                  {breakdown.length === 0 ? <span>N/A</span> : null}
                                                </div>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </details>
                              ))}
                            </div>
                          </div>
	                        </details>
	                            );
	                          })
	                        )}
	                        </div>
	                      ) : null}
	                    </section>
	                  </section>
	                </div>
	              ) : displayKpis.length === 0 ? (
                    <EmptyState title="No KPIs available" message="This job has no KPI results." />
                  ) : (
	                <>
	                  {kpiScorecardContent}

	                  <section ref={kpiDrilldownRef} className={`panel kpi-drilldown-panel${kpiDrilldownOpen ? " is-open" : ""}`}>
	                    <button
	                      type="button"
	                      className="kpi-drilldown-summary"
	                      aria-expanded={kpiDrilldownOpen}
	                      onClick={toggleKpiDrilldown}
	                    >
	                      <span>
	                        <strong>All KPI drill-down</strong>
	                        <small>Raw KPI entries from the job result.</small>
	                      </span>
	                      <span className="kpi-family-pill">{filteredKpis.length} entries</span>
	                    </button>
	                    {kpiDrilldownOpen ? (
	                      <div className="kpi-drilldown-body">
	                      <section className="kpi-toolbar kpi-drilldown-toolbar">
	                        <label className="search-inline kpi-search">
	                          <input
	                            value={kpiSearch}
	                            onChange={(event) => setKpiSearch(event.target.value)}
	                            placeholder="Search KPI or entity..."
	                          />
	                        </label>
	                        <small>
	                          {filteredKpis.length} entries
	                          {kpiRows.length > 0 && kpiFilePath ? ` · ${kpiRows.length} rows from ${kpiFilePath.split("/").at(-1)}` : ""}
	                        </small>
	                      </section>
	                      {filteredKpis.length === 0 ? (
	                        <EmptyState
	                          title="No KPIs found"
	                          message="No KPI entries match the current search."
	                        />
	                      ) : (
	                        <div className="job-kpi-table-wrap kpi-list-wrap">
	                          <table className="table">
	                            <thead>
	                              <tr>
	                                <th>KPI</th>
	                                <th>Entity</th>
	                                <th>Value</th>
	                                <th>Unit</th>
	                              </tr>
	                            </thead>
	                            <tbody>
	                              {filteredKpis.map((kpi) => (
	                                <tr key={kpi.key}>
	                                  <td>{kpi.label}</td>
	                                  <td>{kpi.source || "-"}</td>
	                                  <td>{formatNumber(kpi.value)}</td>
	                                  <td>{kpi.unit || "-"}</td>
	                                </tr>
	                              ))}
	                            </tbody>
	                          </table>
	                        </div>
	                      )}
	                      </div>
	                    ) : null}
	                  </section>
	                </>
	              )}
            </section>
          ) : null}

          {activeTab === "deploy" ? (
            <section className="panel">
              <h2>Model artifacts</h2>
              <p className="jobs-meta">
                Deployment bundle view: manifest on community scope and ONNX model per building scope.
              </p>

              {!isCompleted ? (
                <EmptyState
                  title="Model artifacts available after completion"
                  message="This job is still running or queued."
                />
              ) : resultsLoading || deployManifestQuery.isLoading ? (
                <section className="datasets-loader-preview">
                  <EVChargingLoader label="Loading deployment bundle..." />
                </section>
              ) : simulationIndexQuery.isError ? (
                <EmptyState title="Could not load deployment artifacts" message="Please retry or check orchestrator connectivity." />
              ) : deployBuildingScopes.length > 0 || Boolean(deployManifestQuery.data) ? (
                <div className="deploy-layout">
                  <TimeseriesTree
                    root={deployTreeRoot}
                    communityLabel={communityLabel}
                    helpText="Select Community to inspect manifest. Select a Building to access its ONNX model."
                    isCommunityActive={selectedDeployScopeId === "community"}
                    selectedId={selectedDeployScopeId === "community" ? "__community__" : selectedDeployScopeId}
                    selectedBuildingIds={
                      selectedDeployScopeId === "community" ? new Set<string>() : new Set<string>([selectedDeployScopeId])
                    }
                    selectedAssetIds={new Set()}
                    expanded={new Set()}
                    onSelectCommunity={() => setSelectedDeployScopeId("community")}
                    onSelect={(id) => setSelectedDeployScopeId(id)}
                    onToggle={() => {}}
                  />

                  <section className="deploy-main">
                    {deployActionError ? <p className="error-text">{deployActionError}</p> : null}

                    {selectedDeployScopeId === "community" ? (
                      deployManifestQuery.data ? (
                        <article className="deploy-manifest-card panel">
                          <header className="deploy-card-header">
                            <div>
                              <h3>Artifact Manifest</h3>
                              <small>{deployManifestQuery.data.relativePath}</small>
                            </div>
                            <div className="deploy-card-actions">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setDeployManifestPreviewOpen(true)}
                                iconLeft={<Eye size={14} />}
                              >
                                View
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  void downloadDeployManifest();
                                }}
                                disabled={deployDownloadBusyKey === "manifest"}
                                iconLeft={<Download size={14} />}
                              >
                                {deployDownloadBusyKey === "manifest" ? "Downloading..." : "Download"}
                              </Button>
                            </div>
                          </header>

                          <div className="deploy-summary-grid">
                            <article className="deploy-summary-item">
                              <small>Generated at</small>
                              <strong>{deployManifestSummary.generatedAt}</strong>
                            </article>
                            <article className="deploy-summary-item">
                              <small>Run name</small>
                              <strong>{deployManifestSummary.runName}</strong>
                            </article>
                            <article className="deploy-summary-item">
                              <small>Algorithm</small>
                              <strong>{deployManifestSummary.algorithmName}</strong>
                            </article>
                            <article className="deploy-summary-item">
                              <small>Agent format</small>
                              <strong>{deployManifestSummary.agentFormat}</strong>
                            </article>
                            <article className="deploy-summary-item">
                              <small>ONNX models</small>
                              <strong>{deployManifestSummary.modelCount}</strong>
                            </article>
                            <article className="deploy-summary-item">
                              <small>Source</small>
                              <strong>{deployManifestQuery.data.source}</strong>
                            </article>
                          </div>

                          {deployManifestVisualSummary ? (
                            <section className="deploy-manifest-map">
                              <article>
                                <small>Topology</small>
                                <strong>{deployManifestVisualSummary.agents ?? deployAgentArtifacts.length} agents</strong>
                                <span>{deployAgentArtifacts.length} ONNX artifacts</span>
                              </article>
                              <article>
                                <small>Observations</small>
                                <strong>{deployManifestVisualSummary.totalObservationNames} mapped inputs</strong>
                                <span>{deployManifestVisualSummary.uniqueObservationNames} unique names</span>
                              </article>
                              <article>
                                <small>Actions</small>
                                <strong>{deployManifestVisualSummary.totalActionNames || "-"} named outputs</strong>
                                <span>Per-agent action contracts</span>
                              </article>
                              <article>
                                <small>Reward</small>
                                <strong>{deployManifestVisualSummary.rewardName || "-"}</strong>
                                <span>
                                  {deployManifestVisualSummary.rewardParamCount} params
                                  {deployManifestVisualSummary.wrapperRewardEnabled !== null
                                    ? `, wrapper ${deployManifestVisualSummary.wrapperRewardEnabled ? "on" : "off"}`
                                    : ""}
                                </span>
                              </article>
                            </section>
                          ) : null}

                          {deployArchitecture.rows.length > 0 ? (
                            <NetworkArchitectureGraph
                              eyebrow="Completed model"
                              title="Policy topology"
                              description={deployArchitecture.description}
                              rows={deployArchitecture.rows}
                              stats={deployArchitecture.stats}
                              className="job-model-architecture"
                            />
                          ) : null}
                        </article>
                      ) : (
                        <EmptyState
                          title="Manifest not found"
                          message="No artifact_manifest.json could be resolved for this job."
                        />
                      )
                    ) : selectedDeployBuildingScope ? (
                      selectedDeployOnnx ? (
                        <article className="deploy-model-card panel">
                          <header className="deploy-card-header">
                            <div>
                              <h3>{selectedDeployBuildingScope.label}</h3>
                              <small>ONNX model assigned to this building</small>
                            </div>
                          </header>

                          <dl className="deploy-model-list">
                            <div>
                              <dt>File</dt>
                              <dd>{selectedDeployOnnx.path.split("/").filter(Boolean).pop() || selectedDeployOnnx.path}</dd>
                            </div>
                            <div>
                              <dt>Bundle path</dt>
                              <dd>
                                <code>{selectedDeployOnnx.path}</code>
                              </dd>
                            </div>
                            <div>
                              <dt>Agent index</dt>
                              <dd>{selectedDeployOnnx.agentIndex !== null ? selectedDeployOnnx.agentIndex : "-"}</dd>
                            </div>
                            <div>
                              <dt>Format</dt>
                              <dd>{selectedDeployOnnx.format || "onnx"}</dd>
                            </div>
                            <div>
                              <dt>Observation dims</dt>
                              <dd>{formatDimensionValue(selectedDeployOnnx.observationDimension, "dim") || "-"}</dd>
                            </div>
                            <div>
                              <dt>Action dims</dt>
                              <dd>{formatDimensionValue(selectedDeployOnnx.actionDimension, "dim") || "-"}</dd>
                            </div>
                          </dl>

                          {deployArchitecture.rows.length > 0 ? (
                            <NetworkArchitectureGraph
                              eyebrow="Completed model"
                              title="Building policy shape"
                              description={deployArchitecture.description}
                              rows={deployArchitecture.rows}
                              stats={deployArchitecture.stats}
                              className="job-model-architecture"
                            />
                          ) : null}

                          <section className="deploy-io-panel">
                            <header>
                              <div>
                                <h3>Manifest I/O contract</h3>
                                <small>Observation names and action names resolved for this deployed agent.</small>
                              </div>
                              {selectedDeployContract?.rewardName ? (
                                <span>{selectedDeployContract.rewardName}</span>
                              ) : null}
                            </header>
                            <div className="deploy-io-grid">
                              <ManifestSignalPanel
                                title="Observations in"
                                subtitle={`${selectedDeployOnnx.observationDimension ?? selectedDeployContract?.observations.length ?? 0} encoded dimensions`}
                                items={selectedDeployContract?.observations || []}
                                direction="observations"
                                emptyLabel="The manifest did not expose observation names for this agent."
                              />
                              <ManifestSignalPanel
                                title="Actions out"
                                subtitle={`${selectedDeployOnnx.actionDimension ?? selectedDeployContract?.actions.length ?? 0} action dimensions`}
                                items={selectedDeployContract?.actions || []}
                                direction="actions"
                                emptyLabel="The manifest did not expose action names for this agent."
                              />
                            </div>
                          </section>

                          <OnnxGraphDetails
                            graph={selectedOnnxGraphQuery.data}
                            loading={selectedOnnxGraphQuery.isLoading || selectedOnnxGraphQuery.isFetching}
                            error={selectedOnnxGraphQuery.isError}
                          />

                          <div className="deploy-card-actions">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                void downloadDeployModel(selectedDeployOnnx);
                              }}
                              disabled={deployDownloadBusyKey === `model:${selectedDeployOnnx.path}`}
                              iconLeft={<Download size={14} />}
                            >
                              {deployDownloadBusyKey === `model:${selectedDeployOnnx.path}`
                                ? "Downloading..."
                                : "Download ONNX"}
                            </Button>
                          </div>
                        </article>
                      ) : (
                        <EmptyState
                          title="No ONNX model for this building"
                          message="The bundle manifest did not expose an ONNX artifact for the selected building."
                        />
                      )
                    ) : (
                      <EmptyState
                        title="No building selected"
                        message="Select a building on the left to inspect its ONNX model."
                      />
                    )}
                  </section>
                </div>
              ) : (
                <EmptyState
                  title="No deploy bundle detected"
                  message="No manifest or building-scoped model artifacts were found for this job."
                />
              )}
            </section>
          ) : null}
        </section>
      ) : null}

      <Modal
        title={`Artifact Manifest · ${jobId || "-"}`}
        open={deployManifestPreviewOpen}
        onClose={() => setDeployManifestPreviewOpen(false)}
        width="lg"
      >
        {deployManifestQuery.isLoading ? (
          <section className="datasets-loader-preview">
            <EVChargingLoader label="Loading manifest..." />
          </section>
        ) : deployManifestQuery.data?.content ? (
          <pre className="json-view compact">{deployManifestQuery.data.content}</pre>
        ) : (
          <p className="jobs-meta">No manifest available for this job.</p>
        )}
      </Modal>

      <Modal
        title={`Logs: ${jobId || "-"}`}
        open={overviewLogsOpen}
        onClose={() => {
          setOverviewLogsOpen(false);
          setOverviewLogsDownloadError(null);
        }}
        width="lg"
      >
        <section className="job-logs-modal-content">
          <div className="job-logs-toolbar">
            <div className="job-logs-modal-actions">
              <Button
                variant="ghost"
                iconLeft={<Download size={13} />}
                onClick={() => {
                  void downloadOverviewLogs();
                }}
                disabled={overviewLogsDownloading || (!overviewLogs.available && !hasOverviewLogs)}
              >
                {overviewLogsDownloading ? "Downloading..." : "Download"}
              </Button>
            </div>
          </div>
          {(overviewLogs.loading || (overviewLogs.fetching && !hasOverviewLogs)) ? (
            <section className="datasets-loader-preview">
              <EVChargingLoader label="Loading logs..." />
            </section>
          ) : null}
          {overviewLogsDownloadError ? <p className="error-text">{overviewLogsDownloadError}</p> : null}
          {overviewLogs.error ? <p className="error-text">Could not load logs for this job.</p> : null}
          {!overviewLogs.loading && !overviewLogs.error ? (
            hasOverviewLogs ? (
              <pre className="json-view compact">{overviewLogs.text}</pre>
            ) : (
              <p className="jobs-meta">{overviewLogs.message || "No logs available yet for this job."}</p>
            )
          ) : null}
        </section>
      </Modal>

      <Modal
        title={`${configPreviewMode === "resolved" ? "Resolved Config" : "Experiment Config"} preview: ${configPreviewLabel || "-"}`}
        open={configPreviewOpen}
        onClose={() => {
          setConfigPreviewOpen(false);
          setConfigPreviewTarget("");
          setConfigPreviewLabel("");
          setConfigPreviewMode("base");
          setConfigPreviewJobId("");
        }}
        width="lg"
      >
        {configPreviewQuery.isLoading ? (
          <p className="jobs-meta">
            Loading {configPreviewMode === "resolved" ? "resolved config" : "experiment config"}...
          </p>
        ) : null}
        {configPreviewQuery.isError ? (
          <p className="error-text">
            Could not load this {configPreviewMode === "resolved" ? "resolved config" : "experiment config"} preview.
          </p>
        ) : null}
        {configPreviewQuery.data ? (
          <section className="job-config-preview-modal">
            <pre className="json-view">{configPreviewQuery.data}</pre>
          </section>
        ) : null}
        {!configPreviewQuery.isLoading && !configPreviewQuery.data ? (
          <p className="jobs-meta">
            No {configPreviewMode === "resolved" ? "resolved config" : "experiment config"} data available.
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
