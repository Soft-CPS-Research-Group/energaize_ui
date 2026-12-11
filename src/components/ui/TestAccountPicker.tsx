import { useEffect, useState } from "react";
import { Building2, ChevronRight, House, Search, UserRound } from "lucide-react";
import {
  readTestAccounts,
  type TestAccount,
  type TestAccountChoice,
} from "../../api/testAccounts";
import { isTrainingManagerRole, roleLabel } from "../../utils/roles";
import { communityDisplayName } from "../../utils/communityDisplayName";
import { TrainingManagerArt } from "./TrainingManagerArt";
import "./TestAccountPicker.css";

const profiles = ["REC Managers", "Consumers", "Other profiles"] as const;
const homeCode = (name: string) => name.replace(/[\s-]/g, "").toUpperCase();

export function TestAccountPicker({ onSelect }: {
  onSelect: (choice: TestAccountChoice) => void;
}) {
  const [accounts, setAccounts] = useState<TestAccount[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [profile, setProfile] = useState<(typeof profiles)[number]>(profiles[0]);
  const [search, setSearch] = useState("");
  const [code, setCode] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    setError("");
    readTestAccounts(abort.signal)
      .then(data => { if (!abort.signal.aborted) setAccounts(data); })
      .catch(e => { if (!abort.signal.aborted) setError(e.message); });
    return () => abort.abort();
  }, [attempt]);

  const choices = accounts?.flatMap(account => account.contexts.map(context => ({ account, context }))) ?? [];
  const managers = choices.filter(({ context }) => context.role === "rec_manager");
  const manager = managers.find(({ account }) => account.email.toLowerCase() === "rec@energaize.io") ?? managers[0];
  const demflexHomes = choices.filter(({ context }) =>
    context.role === "prosumer" && !!context.site_id &&
    communityDisplayName(context.community_name ?? "") === "DEMFLEX" &&
    /^RH\d+$/.test(homeCode(context.site_name ?? "")),
  );
  const consumer = demflexHomes.find(({ context }) => homeCode(context.site_name ?? "") === homeCode(code));
  const query = search.trim().toLowerCase();
  const otherProfiles = new Map<string, TestAccountChoice[]>();
  for (const choice of choices) {
    if (choice.context.role === "prosumer" || choice.context.role === "rec_manager") continue;
    const label = roleLabel(choice.context.role);
    if (!`${choice.account.name} ${choice.account.email} ${label}`.toLowerCase().includes(query)) continue;
    const group = otherProfiles.get(label) ?? [];
    if (!group.some(entry => entry.account.id === choice.account.id)) group.push(choice);
    otherProfiles.set(label, group);
  }

  return (
    <section className="test-account-directory" aria-label="Test accounts">
      <div className="test-profile-tabs" role="group" aria-label="Profiles">
        {profiles.map(name => (
          <button type="button" key={name} aria-pressed={profile === name} onClick={() => setProfile(name)}>
            {name}
          </button>
        ))}
      </div>
      {!accounts && !error && <p role="status">Loading test accounts…</p>}
      {error && <div role="alert">
        <p>{error}</p>
        <button type="button" className="btn" onClick={() => setAttempt(n => n + 1)}>Try again</button>
      </div>}
      {accounts && !error && profile === "REC Managers" && (
        manager ? (
          <button type="button" className="test-account-row test-account-featured" onClick={() => onSelect({
            account: manager.account,
            context: { ...manager.context, community_id: null, community_name: null },
          })}>
            <Building2 size={20} />
            <span><strong>REC Manager</strong><small>{manager.account.email} · All communities</small></span>
            <ChevronRight size={16} />
          </button>
        ) : <p className="test-account-empty">No REC Manager demo account is available.</p>
      )}
      {accounts && !error && profile === "Consumers" && (
        <div className="test-account-consumer">
          <div className="test-account-consumer-title"><House size={18} /><h4>DEMFLEX homes</h4></div>
          <p>Enter your home code (RH followed by the home number, for example RH38). All demo homes use the same password.</p>
          {demflexHomes.length ? (
            <div className="test-account-consumer-input">
              <label className="test-account-search">
                <input aria-label="Home code" autoComplete="off" placeholder="RH38" value={code}
                  onChange={event => setCode(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === "Enter" && consumer) {
                      event.preventDefault();
                      onSelect(consumer);
                    }
                  }} />
              </label>
              <button type="button" className="btn btn-primary" disabled={!consumer}
                onClick={() => { if (consumer) onSelect(consumer); }}>Use home</button>
            </div>
          ) : <p>No DEMFLEX demo homes are available.</p>}
          {demflexHomes.length > 0 && /^RH\d{2,}$/.test(homeCode(code)) && !consumer &&
            <p role="status">No DEMFLEX demo home matches that code.</p>}
        </div>
      )}
      {accounts && !error && profile === "Other profiles" && <>
        <label className="test-account-search">
          <Search size={16} />
          <input type="search" aria-label="Search test accounts" placeholder="Name or profile…"
            value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <div className="test-account-groups">
          {[...otherProfiles].sort(([a], [b]) => a.localeCompare(b)).map(([label, group]) => (
            <section key={label} className="test-account-group" aria-label={label}>
              <h4>{isTrainingManagerRole(group[0].context.role) ? <TrainingManagerArt /> : <UserRound size={15} />}{label}</h4>
              {group.sort((a, b) => a.account.name.localeCompare(b.account.name)).map(choice => (
                <button type="button" className="test-account-row" key={choice.account.id} onClick={() => onSelect(choice)}>
                  <UserRound size={19} />
                  <span><strong>{choice.account.name}</strong><small>{choice.account.email}</small></span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </section>
          ))}
          {!otherProfiles.size && <p className="test-account-empty">{query ? "No matching accounts." : "No other demo profiles are available."}</p>}
        </div>
      </>}
    </section>
  );
}
