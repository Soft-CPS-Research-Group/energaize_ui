import catalogue from "../data/algorithmCatalogue.json";

export const PIPELINE_SCHEMA_VERSION = "algorithms.config.v1";

export interface StageSchema {
  $ref?: string;
  allOf?: StageSchema[];
  anyOf?: StageSchema[];
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, StageSchema>;
  required?: string[];
  items?: StageSchema;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  minItems?: number;
}

interface AlgorithmEntry {
  schema: StageSchema;
  learning: string;
  status: string;
  interfaces: string[];
  dynamicTopology: boolean;
  finalStageOnly: boolean;
  standaloneOnly: boolean;
  singleController: boolean;
}

type ConfigObject = Record<string, unknown>;

const definitions: Record<string, StageSchema> = catalogue.$defs;
export const algorithmCatalogue: Record<string, AlgorithmEntry> = catalogue.agents;

export function getAlgorithmEntry(name: string): AlgorithmEntry | undefined {
  return Object.prototype.hasOwnProperty.call(algorithmCatalogue, name) ? algorithmCatalogue[name] : undefined;
}

export function configObject(value: unknown): ConfigObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as ConfigObject : undefined;
}

export function isPipelineConfig(value: ConfigObject | null): boolean {
  return Boolean(value && ("pipeline" in value || value.schema_version === PIPELINE_SCHEMA_VERSION));
}

export function getPipelineStages(value: unknown): ConfigObject[] {
  if (!Array.isArray(value) || !value.every(stage => configObject(stage))) return [];
  return value;
}

export function resolveStageSchema(schema: StageSchema): StageSchema {
  const { $ref, allOf, ...fields } = schema;
  const reference = $ref ?? allOf?.[0]?.$ref;
  return reference ? { ...definitions[reference.replace("#/$defs/", "")], ...fields } : fields;
}

function requiredFields(schema: StageSchema): ConfigObject {
  const resolved = resolveStageSchema(schema);
  return Object.fromEntries((resolved.required || []).flatMap(key => {
    const field = resolveStageSchema(resolved.properties?.[key] || {});
    if (field.default !== undefined) return [[key, field.default]];
    if (field.const !== undefined) return [[key, field.const]];
    if (field.properties) return [[key, requiredFields(field)]];
    return [];
  }));
}

export function makePipelineStage(algorithm: string): ConfigObject {
  if (algorithm === catalogue.defaultStage.algorithm) return catalogue.defaultStage;
  return { ...requiredFields(getAlgorithmEntry(algorithm)?.schema || {}), algorithm };
}

function fieldIssue(value: unknown, source: StageSchema, path: string): string | undefined {
  const schema = resolveStageSchema(source);
  if (schema.anyOf && !schema.anyOf.some(choice => !fieldIssue(value, choice, path))) {
    return `${path} has an unsupported value.`;
  }
  if (schema.enum && !schema.enum.includes(value) || schema.const !== undefined && schema.const !== value) {
    return `${path} has an unsupported value.`;
  }
  const object = configObject(value);
  if (schema.type === "object" && !object ||
      schema.type === "array" && !Array.isArray(value) ||
      schema.type === "null" && value !== null ||
      schema.type === "string" && typeof value !== "string" ||
      schema.type === "boolean" && typeof value !== "boolean" ||
      schema.type === "integer" && !Number.isInteger(value) ||
      schema.type === "number" && (typeof value !== "number" || !Number.isFinite(value))) {
    return `${path} must be of type ${schema.type}.`;
  }
  if (typeof value === "number" && (
    schema.minimum !== undefined && value < schema.minimum ||
    schema.maximum !== undefined && value > schema.maximum ||
    schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum ||
    schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum
  )) return `${path} is outside the allowed range.`;
  if (typeof value === "string" && value.length < (schema.minLength || 0)) return `${path} is too short.`;
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems || 0)) return `${path} needs more entries.`;
    if (schema.items) {
      for (const [index, item] of value.entries()) {
        const issue = fieldIssue(item, schema.items, `${path}[${index}]`);
        if (issue) return issue;
      }
    }
  }
  if (object && schema.properties) {
    for (const key of schema.required || []) {
      if (object[key] === undefined) return `Enter ${path}.${key}.`;
    }
    for (const [key, field] of Object.entries(schema.properties)) {
      if (object[key] === undefined) continue;
      const issue = fieldIssue(object[key], field, `${path}.${key}`);
      if (issue) return issue;
    }
  }
}

export function pipelineStageIssue(stage: ConfigObject, index: number, stages: ConfigObject[], simulator: ConfigObject): string | undefined {
  const name = typeof stage.algorithm === "string" ? stage.algorithm : "";
  const entry = getAlgorithmEntry(name);
  if (!entry) return name ? `${name} is missing from this catalogue. Check the version in the YAML editor.` : "Choose an algorithm.";
  if (!entry.interfaces.includes(String(simulator.interface ?? "flat"))) {
    return `${name} requires the ${entry.interfaces.join(" or ")} simulator interface.`;
  }
  if (simulator.topology_mode === "dynamic" && !entry.dynamicTopology) return `${name} requires static topology.`;
  if (entry.standaloneOnly && stages.length !== 1) return `${name} requires a single-stage pipeline.`;
  if (entry.finalStageOnly && index !== stages.length - 1) return `${name} must be the final stage.`;
  if (entry.singleController && (stage.count ?? 1) !== 1) return `${name} requires one controller.`;
  return fieldIssue(stage, entry.schema, `Stage ${index + 1}`);
}

export function pipelineConfigIssue(config: ConfigObject | null): string | undefined {
  if (!config) return "Enter a valid configuration.";
  if (config.schema_version !== undefined && config.schema_version !== PIPELINE_SCHEMA_VERSION) return "This schema version requires the YAML editor.";
  if ("algorithm" in config) return "Remove the legacy algorithm section in the YAML editor to save this pipeline.";
  const stages = getPipelineStages(config.pipeline);
  if (!stages.length) return "Add at least one valid pipeline stage.";
  const metadata = configObject(config.metadata) || {};
  const simulator = configObject(config.simulator) || {};
  const required = [metadata.experiment_name, metadata.run_name, simulator.dataset_name, simulator.dataset_path, simulator.reward_function];
  if (required.some(value => typeof value !== "string" || !value.trim())) return "Complete the experiment, dataset and reward fields.";
  if (simulator.topology_mode === "dynamic" && simulator.interface !== "entity") return "Dynamic topology requires the entity interface.";
  return stages.map((stage, index) => pipelineStageIssue(stage, index, stages, simulator)).find(Boolean);
}
