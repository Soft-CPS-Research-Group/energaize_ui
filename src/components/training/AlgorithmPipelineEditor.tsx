import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import YAML from "yaml";
import { Button } from "../ui/Button";
import {
  algorithmCatalogue, configObject, getAlgorithmEntry, makePipelineStage, resolveStageSchema, type StageSchema,
} from "../../utils/algorithmPipeline";

type Stage = Record<string, unknown>;

const algorithmNames = Object.keys(algorithmCatalogue);

function fieldLabel(key: string, schema: StageSchema) {
  return schema.title || key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
}

function setParameter(values: Stage, key: string, value: unknown): Stage {
  const updated = { ...values };
  if (value === undefined) delete updated[key];
  else updated[key] = value;
  return updated;
}

function StructuredParameter({ label, value, onChange }: { label: string; value: unknown; onChange: (value: unknown) => void }) {
  const formatted = value === undefined ? "" : YAML.stringify(value).trimEnd();
  const [draft, setDraft] = useState(formatted);
  const [error, setError] = useState("");
  useEffect(() => { setDraft(formatted); setError(""); }, [formatted]);
  return <label>
    <span>{label}</span>
    <textarea rows={3} value={draft} aria-invalid={Boolean(error)} onChange={event => {
      const text = event.currentTarget.value;
      setDraft(text);
      try {
        if (text.trim()) YAML.parse(text);
        event.currentTarget.setCustomValidity("");
        setError("");
      } catch {
        event.currentTarget.setCustomValidity("Enter valid YAML.");
        setError("Enter valid YAML.");
      }
    }} onBlur={event => {
      if (event.currentTarget.validity.valid && draft !== formatted) onChange(draft.trim() ? YAML.parse(draft) : undefined);
    }} />
    {error && <small role="alert">{error}</small>}
  </label>;
}

function StageParameter({ name, source, value, required, onChange }: {
  name: string;
  source: StageSchema;
  value: unknown;
  required: boolean;
  onChange: (value: unknown) => void;
}) {
  const resolved = resolveStageSchema(source);
  const alternatives = resolved.anyOf?.filter(choice => choice.type !== "null");
  const schema = alternatives?.length === 1 ? { ...resolved, ...resolveStageSchema(alternatives[0]) } : resolved;
  const nullable = resolved.anyOf?.some(choice => choice.type === "null");
  const label = fieldLabel(name, source);
  const choices = schema.enum ?? (schema.type === "boolean" ? [true, false] : undefined);
  const properties = schema.properties;
  const object = configObject(value);
  const help = schema.description ? <small className="jobs-meta">{schema.description}</small> : null;

  if (schema.const !== undefined) return null;
  if (properties && (value === undefined || value === null || object)) {
    return <details className="algorithm-parameter-group">
      <summary>{label}{required && value === undefined ? " · required" : ""}</summary>
      {help}
      <div className="config-param-grid">
        {Object.entries(properties).map(([key, child]) => (
          <StageParameter key={key} name={key} source={child} value={object?.[key]}
            required={schema.required?.includes(key) ?? false}
            onChange={next => onChange(setParameter(object || {}, key, next))} />
        ))}
        {!required && value !== undefined && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(undefined)}>Clear {label}</Button>
        )}
      </div>
    </details>;
  }
  if (choices) {
    const selected = choices.indexOf(value);
    const defaultLabel = schema.default === undefined ? "Choose an option" : `Default (${String(schema.default)})`;
    return <label>
      <span>{label}</span>
      <select value={selected < 0 ? (value === null ? "null" : "") : selected} onChange={event => {
        const key = event.target.value;
        onChange(key === "" ? undefined : key === "null" ? null : choices[Number(key)]);
      }}>
        <option value="">{defaultLabel}</option>
        {choices.map((choice, index) => <option key={index} value={index}>{String(choice)}</option>)}
        {nullable && !choices.includes(null) && <option value="null">None</option>}
      </select>
      {help}
    </label>;
  }
  if (schema.type === "string" || schema.type === "integer" || schema.type === "number") {
    const numeric = schema.type !== "string";
    return <label>
      <span>{label}</span>
      <input type={numeric ? "number" : "text"} step={schema.type === "number" ? "any" : undefined}
        min={schema.minimum} max={schema.maximum} value={value === undefined || value === null ? "" : String(value)}
        placeholder={value === null ? "None" : schema.default === undefined ? undefined : String(schema.default)}
        onChange={event => onChange(event.target.value === "" ? undefined : numeric ? event.target.valueAsNumber : event.target.value)} />
      {help}
    </label>;
  }
  return <StructuredParameter label={label} value={value} onChange={onChange} />;
}

export function AlgorithmPipelineEditor({ stages, onChange, preview }: {
  stages: Stage[];
  onChange: (stages: Stage[]) => void;
  preview?: (stage: Stage) => ReactNode;
}) {
  const [selected, setSelected] = useState(0);
  const active = Math.min(selected, Math.max(stages.length - 1, 0));
  const stage = stages[active];
  const name = typeof stage?.algorithm === "string" ? stage.algorithm : "";
  const entry = getAlgorithmEntry(name);
  const stageSchema = entry ? resolveStageSchema(entry.schema) : undefined;

  function move(direction: number) {
    const next = [...stages];
    [next[active], next[active + direction]] = [next[active + direction], next[active]];
    setSelected(active + direction);
    onChange(next);
  }

  function replaceStage(value: Stage) {
    onChange(stages.map((current, index) => index === active ? value : current));
  }

  if (!stage) return <p role="alert">Open the YAML editor to fix this pipeline.</p>;

  return <>
    <div className="algorithm-stage-toolbar">
      <label>Stage <select value={active} onChange={event => setSelected(Number(event.target.value))}>
        {stages.map((item, index) => <option key={index} value={index}>{index + 1}. {String(item.algorithm || "Choose an algorithm")}</option>)}
      </select></label>
      <Button type="button" size="sm" variant="secondary" iconLeft={<Plus size={14} />} onClick={() => {
        setSelected(stages.length);
        onChange([...stages, {}]);
      }}>Add stage</Button>
      {stages.length > 1 && <>
        <Button type="button" size="sm" variant="ghost" iconOnly aria-label="Move stage earlier" title="Move stage earlier"
          iconLeft={<ArrowUp size={14} />} disabled={active === 0} onClick={() => move(-1)} />
        <Button type="button" size="sm" variant="ghost" iconOnly aria-label="Move stage later" title="Move stage later"
          iconLeft={<ArrowDown size={14} />} disabled={active === stages.length - 1} onClick={() => move(1)} />
        <Button type="button" size="sm" variant="ghost" iconOnly aria-label="Remove stage" title="Remove stage"
          iconLeft={<Trash2 size={14} />} onClick={() => {
            setSelected(Math.max(active - 1, 0));
            onChange(stages.filter((_, index) => index !== active));
          }} />
      </>}
    </div>
    <div className="config-param-grid" key={`${active}:${name}`}>
      <label><span>Algorithm</span><select value={name} onChange={event => replaceStage(makePipelineStage(event.target.value))}>
        <option value="" disabled>Choose an algorithm</option>
        {name && !entry && <option value={name}>{name}</option>}
        {algorithmNames.map(algorithm => <option key={algorithm}>{algorithm}</option>)}
      </select></label>
      {entry && <p className="jobs-meta algorithm-capabilities">
        {entry.interfaces.join(" / ")} interface · {entry.dynamicTopology ? "Static and dynamic topology" : "Static topology"}
        {entry.status === "experimental" ? " · Experimental" : ""}
      </p>}
      {Object.entries(stageSchema?.properties || {}).filter(([key]) => key !== "algorithm" && !(key === "count" && entry?.singleController)).map(([key, source]) => (
        <StageParameter key={key} name={key} source={source} value={stage[key]}
          required={stageSchema?.required?.includes(key) ?? false}
          onChange={value => replaceStage(setParameter(stage, key, value))} />
      ))}
    </div>
    {preview?.(stage)}
  </>;
}
