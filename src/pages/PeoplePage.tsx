import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { House, MailPlus, Search, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";
import { identity, type PeopleDirectory, type Person } from "../api/identityApi";
import { ProfileAvatar } from "../components/ui/ProfileAvatar";
import { useAuth } from "../contexts/AuthContext";
import { roleLabel } from "../utils/roles";
import "./PeoplePage.css";

export interface CommunityPeopleScope {
  id: string;
  siteIds: string[];
  memberIds: string[];
}

const accessLabels: Record<string, string> = {
  owner: "Owner",
  manager: "Can manage",
  visitor: "Can view",
};

function invitationStatus(person: Person) {
  if (person.invitation?.expired) return "Invitation expired";
  if (person.email_delivery === "failed") return "Email failed";
  if (person.email_delivery === "queued") return "Email queued";
  return "Pending email delivery";
}

export function PeoplePage({ scope }: { scope?: CommunityPeopleScope }): JSX.Element {
  const { session } = useAuth();
  const [directory, setDirectory] = useState<PeopleDirectory | null>(null);
  const [view, setView] = useState<"people" | "homes">("people");
  const [search, setSearch] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [resource, setResource] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inviteTrigger = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setDirectory(await identity<PeopleDirectory>("/people"));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
      await load();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const siteIds = scope && new Set(scope.siteIds);
  const memberIds = scope && new Set(scope.memberIds);
  const homes = (directory?.homes ?? []).filter(home => !siteIds || siteIds.has(home.id));
  const homeNames = new Map(homes.map(home => [home.id, home.name || home.details?.name || "Home"]));
  const homeName = (id: string) => homeNames.get(id) ?? "Home";
  const shareable = new Set(directory?.shareable_homes);
  const communities = (directory?.communities ?? []).filter(community => !scope || community.id === scope.id);
  const people = (directory?.people ?? []).map(person => ({
    ...person,
    homes: person.homes.filter(home => !siteIds || siteIds.has(home.site_id)),
    invitation: !scope || person.invitation?.rec_id === scope.id ||
      !!(person.invitation?.site_id && siteIds?.has(person.invitation.site_id)) ? person.invitation : null,
  })).filter(person => !scope || person.homes.length || person.invitation || memberIds?.has(person.id));
  const peopleByHome = new Map<string, Person[]>();
  for (const person of people) {
    for (const home of person.homes) {
      const members = peopleByHome.get(home.site_id) ?? [];
      members.push(person);
      peopleByHome.set(home.site_id, members);
    }
  }
  const query = search.trim().toLowerCase();
  const displayedPeople = people.filter(person =>
    [person.name, person.contact_email || person.email, ...person.homes.map(home => homeName(home.site_id))]
      .some(value => value.toLowerCase().includes(query)),
  ).sort((a, b) => a.name.localeCompare(b.name));
  const displayedHomes = homes.filter(home =>
    [homeName(home.id), ...(peopleByHome.get(home.id) ?? []).map(person => person.name)]
      .some(value => value.toLowerCase().includes(query)),
  ).sort((a, b) => homeName(a.id).localeCompare(homeName(b.id), undefined, { numeric: true }));
  const shareableHomes = homes.filter(home => shareable.has(home.id));
  const canInvite = shareableHomes.length > 0 || communities.length > 0;

  function openInvitation(siteId?: string) {
    setResource(siteId ? `site:${siteId}` : "");
    setInviteOpen(true);
  }

  function closeInvitation() {
    setInviteOpen(false);
    setResource("");
    requestAnimationFrame(() => inviteTrigger.current?.focus());
  }

  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const [kind, id] = resource.split(":");
    if (!id) return;
    void run(async () => {
      await identity("/invitations", "POST", {
        name: data.get("name"),
        email: data.get("email"),
        relation: data.get("relation") || "visitor",
        ...(kind === "site" ? { site_id: id } : { rec_id: id }),
      });
      setView("people");
      setSearch("");
      closeInvitation();
    }, "Invitation queued for email delivery.");
  }

  return <div className="people-workspace">
    <header className="people-heading">
      <span className="people-heading-icon"><House size={24} /></span>
      <div>
        <h1>Homes and people</h1>
        <p>Manage shared access to {scope ? "homes in this community" : "your homes"}.</p>
      </div>
      {canInvite && <button className="people-button people-button-primary" type="button" ref={inviteTrigger}
        aria-expanded={inviteOpen} onClick={() => inviteOpen ? closeInvitation() : openInvitation()}>
        <MailPlus size={16} /> Invite someone
      </button>}
    </header>
    {!scope && <Link className="people-back" to="/app/account">My account</Link>}
    {error && <div className="people-feedback people-error" role="alert">
      {error} <button type="button" className="people-text-button" onClick={() => void load()}>Reload directory</button>
    </div>}
    {message && <p className="people-feedback" role="status">{message}</p>}
    {!directory && !error && <p role="status">Loading homes and people…</p>}

    {inviteOpen && canInvite && <section className="people-invite" aria-labelledby="people-invite-title">
      <h2 id="people-invite-title">New invitation</h2>
      <p>The recipient gets a link to activate their account or accept access.</p>
      <form className="people-invite-form" onSubmit={invite}>
        <label>Name<input name="name" autoComplete="off" autoFocus required maxLength={120} /></label>
        <label>Email<input name="email" autoComplete="off" required type="email" /></label>
        <label>Home or community
          <select required value={resource} onChange={event => setResource(event.target.value)}>
            <option value="">Choose…</option>
            {shareableHomes.map(home => <option key={home.id} value={`site:${home.id}`}>{homeName(home.id)}</option>)}
            {communities.map(community => <option key={community.id} value={`rec:${community.id}`}>{scope ? "Community member" : `${community.name} · Community member`}</option>)}
          </select>
        </label>
        {resource.startsWith("site:") && <label>Access
          <select name="relation" defaultValue="visitor">
            <option value="visitor">View home</option>
            <option value="manager">Manage home and equipment</option>
            {session?.role === "rec_manager" && <option value="owner">Own and share home</option>}
          </select>
        </label>}
        <div className="people-invite-actions">
          <button className="people-button" type="button" disabled={busy} onClick={closeInvitation}>Cancel</button>
          <button className="people-button people-button-primary" disabled={busy}>Send invitation</button>
        </div>
      </form>
    </section>}

    {directory && <section className="people-directory" aria-label="Access directory">
      <div className="people-directory-toolbar">
        <div className="people-view-switch" role="group" aria-label="Directory view">
          <button type="button" aria-pressed={view === "people"} onClick={() => { setView("people"); setSearch(""); }}>
            <UsersRound size={17} /> People <span>{people.length}</span>
          </button>
          <button type="button" aria-pressed={view === "homes"} onClick={() => { setView("homes"); setSearch(""); }}>
            <House size={17} /> Homes <span>{homes.length}</span>
          </button>
        </div>
        <label className="people-search"><Search size={16} />
          <input type="search" aria-label={view === "people" ? "Search people" : "Search homes"} placeholder={view === "people" ? "Search people…" : "Search homes…"}
            value={search} onChange={event => setSearch(event.target.value)} />
        </label>
      </div>
      {view === "people" ? (
        displayedPeople.length ? <div className="people-data-scroll"><table className="people-data">
          <thead><tr><th scope="col">Person</th><th scope="col">Account</th><th scope="col">Homes and access</th><th scope="col">Invitation</th></tr></thead>
          <tbody>{displayedPeople.map(person => <tr key={person.id}>
            <td><div className="people-identity">
              <ProfileAvatar session={person} />
              <div><strong>{person.name}</strong><small>{person.contact_email || person.email}</small></div>
            </div></td>
            <td><strong className="people-account-role">{(person.roles || [person.role])
              .map(role => role === "prosumer" ? "Consumer" : role === "rec_manager" ? "REC Manager" : roleLabel(role))
              .join(", ")}</strong>
              <small>{person.activated ? "Active" : "Awaiting activation"}</small></td>
            <td>{person.homes.length ? person.homes.map(home => {
              const siteName = homeName(home.site_id);
              const canEdit = shareable.has(home.site_id) && home.relation !== "owner" && person.id !== session?.id;
              const path = `/homes/${home.site_id}/members/${person.id}`;
              return <div key={home.site_id} className="people-access">
                <strong>{siteName}</strong>
                {canEdit ? <>
                  <select aria-label={`Access for ${person.name} at ${siteName}`} disabled={busy} value={home.relation}
                    onChange={event => {
                      const relation = event.target.value;
                      void run(() => identity(path, "PATCH", { relation }), "Access updated.");
                    }}>
                    <option value="visitor">Can view</option><option value="manager">Can manage</option>
                  </select>
                  <button type="button" className="people-text-button" disabled={busy} onClick={() => {
                    if (window.confirm(`Remove ${person.name}'s access to ${siteName}?`)) {
                      void run(() => identity(path, "DELETE"), "Access removed.");
                    }
                  }}>Remove</button>
                </> : <span>{accessLabels[home.relation] || home.relation}</span>}
              </div>;
            }) : <span className="people-muted">—</span>}</td>
            <td>{person.invitation ? <>
              {person.invitation.site_id && <strong>{homeName(person.invitation.site_id)}</strong>}
              {person.invitation.rec_id && !person.invitation.site_id && <strong>Community member</strong>}
              <small>{invitationStatus(person)}</small>
              <button type="button" className="people-text-button" disabled={busy}
                onClick={() => void run(() => identity(`/invitations/${person.id}/resend`, "POST"), "Invitation resent.")}>Resend invitation</button>
            </> : <span className="people-muted">—</span>}</td>
          </tr>)}</tbody>
        </table></div> : <p className="people-empty">{query ? "No people match your search." : "No people have shared access here yet."}</p>
      ) : (
        displayedHomes.length ? <div className="people-data-scroll"><table className="people-data">
          <thead><tr><th scope="col">Home</th><th scope="col">People with access</th><th scope="col">Sharing</th></tr></thead>
          <tbody>{displayedHomes.map(home => <tr key={home.id}>
            <td><div className="people-home-label"><House size={17} /><strong>{homeName(home.id)}</strong></div></td>
            <td>{peopleByHome.get(home.id)?.map(person => person.name).join(", ") || "No one assigned"}</td>
            <td>{shareable.has(home.id)
              ? <button className="people-text-button" type="button" onClick={() => openInvitation(home.id)}>Invite to home</button>
              : <span className="people-muted">Sharing managed by the owner</span>}</td>
          </tr>)}</tbody>
        </table></div> : <p className="people-empty">{query ? "No homes match your search." : "No homes are available here yet."}</p>
      )}
    </section>}
  </div>;
}
