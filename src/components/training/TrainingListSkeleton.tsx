export function TrainingListSkeleton({ kind }: { kind: "datasets" | "configs" }) {
  const columns = kind === "datasets" ? [48, 12, 20, 20] : [68, 32];
  return <div className="training-list-skeleton" role="status">
    <span className="sr-only">{kind === "datasets" ? "Loading datasets…" : "Loading experiment configs…"}</span>
    <div aria-hidden="true">
      {Array.from({ length: 7 }, (_, row) => <div className="training-skeleton-row" key={row}>
        {columns.map((width, column) => <div key={column} style={{ flex: `${width} 1 0` }}>
          <i style={{ width: row === 0 ? "40%" : `${[82, 62, 74][(row + column) % 3]}%` }} />
        </div>)}
      </div>)}
    </div>
  </div>;
}
