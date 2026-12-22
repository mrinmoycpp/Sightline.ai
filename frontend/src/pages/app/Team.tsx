import { useState } from 'react';
import { Alert, Badge, Loading, PageHeader } from '../../components/ui';
import { formatDate } from '../../lib/api';
import { useOrgApi, useResource } from '../../lib/useResource';

export default function Team() {
  const { data, error, loading, reload } = useResource('/orgs/members');
  const { post, del } = useOrgApi();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [actionError, setActionError] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');

  async function invite(e: React.FormEvent) {
    e.preventDefault(); setActionError(''); setInviteUrl('');
    try {
      const res = await post('/orgs/invites', { email, role });
      setInviteUrl(res.inviteUrl);
      setEmail('');
      await reload();
    } catch (err: any) { setActionError(err.message); }
  }

  if (loading) return <Loading />;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div>
      <PageHeader title="Team" subtitle="Role-based access: owner, admin, editor and viewer. Every workspace action is isolated to your organization." />
      {actionError && <div className="mb-5"><Alert kind="error">{actionError}</Alert></div>}
      {inviteUrl && <div className="mb-5"><Alert kind="success">Invitation created. Share this link: <code className="break-all">{inviteUrl}</code></Alert></div>}
      <form onSubmit={invite} className="card mb-6 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1"><label className="label" htmlFor="invite-email">Invite email</label><input id="invite-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label" htmlFor="invite-role">Role</label><select id="invite-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}><option>editor</option><option>admin</option><option>viewer</option></select></div>
        <button className="btn-primary">Send invite</button>
      </form>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="font-semibold">Members</h2>
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {(data?.members || []).map((m: any) => (
              <li key={m.id} className="flex items-center justify-between py-2">
                <div><div className="font-medium">{m.user.name}</div><div className="text-xs text-ink/55">{m.user.email}</div></div>
                <div className="flex items-center gap-2"><Badge>{m.role}</Badge>{m.role !== 'owner' && <button className="text-xs text-red-700 hover:underline" onClick={async () => { await del(`/orgs/members/${m.user.id}`); await reload(); }}>Remove</button>}</div>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <h2 className="font-semibold">Pending invitations</h2>
          {!data?.invitations?.length ? <p className="prose-muted mt-2">No pending invitations.</p> : (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {data.invitations.map((i: any) => (
                <li key={i.id} className="flex items-center justify-between py-2">
                  <span>{i.email} <Badge>{i.role}</Badge></span>
                  <span className="text-xs text-ink/50">expires {formatDate(i.expiresAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
