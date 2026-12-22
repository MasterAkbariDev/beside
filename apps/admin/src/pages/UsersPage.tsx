import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, KeyRound, Trash2, Eye, Ban } from 'lucide-react';
import { apiFetch, AdminPair, AdminReset, AdminUser } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { ConfirmDialog, Drawer, Modal, StatusPill, Tabs } from '../components/UI';
import { DataTable, Column } from '../components/DataTable';
import { useToast } from '../components/Toast';

export function UsersPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'users' | 'pairs' | 'resets'>('users');
  const [createOpen, setCreateOpen] = useState(false);
  const [inspectUser, setInspectUser] = useState<AdminUser | null>(null);
  const [resetUser, setResetUser] = useState<AdminUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'user' | 'pair'; id: string; label: string } | null>(null);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPass, setNewPass] = useState('');
  const [resetPass, setResetPass] = useState('');

  const usersQ = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<{ users: AdminUser[] }>('/users'),
  });
  const pairsQ = useQuery({
    queryKey: ['admin-pairs'],
    queryFn: () => apiFetch<{ pairs: AdminPair[] }>('/pairs'),
  });
  const resetsQ = useQuery({
    queryKey: ['admin-resets'],
    queryFn: () => apiFetch<{ resets: AdminReset[] }>('/resets'),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({ name: newName, email: newEmail, password: newPass }),
      }),
    onSuccess: () => {
      toast.push('User created');
      setCreateOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPass('');
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const resetPassMut = useMutation({
    mutationFn: () =>
      apiFetch(`/users/${resetUser!.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPass }),
      }),
    onSuccess: () => {
      toast.push('Password updated');
      setResetUser(null);
      setResetPass('');
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const deleteMut = useMutation({
    mutationFn: () =>
      deleteTarget!.kind === 'user'
        ? apiFetch(`/users/${deleteTarget!.id}`, { method: 'DELETE' })
        : apiFetch(`/pairs/${deleteTarget!.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.push(deleteTarget!.kind === 'user' ? 'User deleted' : 'Pair removed');
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['admin-pairs'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const revokeMut = useMutation({
    mutationFn: (id: number) => apiFetch(`/resets/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.push('Reset code revoked');
      qc.invalidateQueries({ queryKey: ['admin-resets'] });
    },
    onError: (e: Error) => toast.push(e.message, 'error'),
  });

  const userCols: Column<AdminUser>[] = [
    {
      key: 'name',
      label: 'User',
      sortValue: (u) => u.name || u.email,
      render: (u) => (
        <div>
          <div style={{ fontWeight: 600 }}>{u.name || 'Unnamed'}</div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{u.email}</div>
        </div>
      ),
    },
    {
      key: 'pair',
      label: 'Pair',
      sortValue: (u) => (u.pairId ? 1 : 0),
      render: (u) =>
        u.pairId ? (
          <StatusPill label="Paired" tone="mint" dot />
        ) : (
          <StatusPill label="Unpaired" tone="neutral" />
        ),
    },
    {
      key: 'telemetry',
      label: 'Telemetry',
      render: (u) => (
        <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {u.lastSeenAt ? `${u.batteryPercent}%${u.isCharging ? ' ⚡' : ''} • ${u.networkType}` : 'No heartbeat'}
        </div>
      ),
    },
    {
      key: 'movement',
      label: 'Movement',
      sortValue: (u) => u.movementStatus,
      render: (u) => (
        <StatusPill
          label={u.isLikelySleeping ? 'sleeping' : u.movementStatus || 'unknown'}
          tone={u.isLikelySleeping ? 'sky' : u.movementStatus === 'unknown' ? 'neutral' : 'rose'}
        />
      ),
    },
    {
      key: 'createdAt',
      label: 'Created',
      sortValue: (u) => u.createdAt,
      render: (u) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(u.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (u) => (
        <div className="row" style={{ gap: 6 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => setInspectUser(u)} title="Inspect">
            <Eye size={13} />
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => { setResetUser(u); setResetPass(''); }} title="Reset password">
            <KeyRound size={13} />
          </button>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => setDeleteTarget({ kind: 'user', id: u.id, label: u.email })}
            title="Delete user"
          >
            <Trash2 size={13} />
          </button>
        </div>
      ),
    },
  ];

  const pairCols: Column<AdminPair>[] = [
    {
      key: 'members',
      label: 'Members',
      render: (p) => (
        <div>
          <div style={{ fontSize: 12 }}>{p.userAEmail || p.userA}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.userBEmail || (p.userB || 'Waiting for partner')}</div>
        </div>
      ),
    },
    {
      key: 'code',
      label: 'Invite Code',
      sortValue: (p) => p.inviteCode,
      render: (p) => <code className="code-box" style={{ padding: '4px 8px' }}>{p.inviteCode}</code>,
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (p) => p.status,
      render: (p) => <StatusPill label={p.status} tone={p.status === 'active' ? 'mint' : 'champagne'} dot />,
    },
    {
      key: 'data',
      label: 'Data',
      sortValue: (p) => p.locationCount,
      render: (p) => (
        <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {p.locationCount} loc • {p.messageCount} msg
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Created',
      sortValue: (p) => p.createdAt,
      render: (p) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(p.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (p) => (
        <button
          className="btn btn-danger btn-sm"
          onClick={() => setDeleteTarget({ kind: 'pair', id: p.id, label: p.inviteCode })}
        >
          <Trash2 size={13} /> Remove
        </button>
      ),
    },
  ];

  const resetCols: Column<AdminReset>[] = [
    { key: 'email', label: 'Email', sortValue: (r) => r.email, render: (r) => r.email },
    { key: 'code', label: 'Code', render: (r) => <code className="mono">{r.maskedCode}</code> },
    {
      key: 'status',
      label: 'State',
      sortValue: (r) => (r.used ? 1 : 0),
      render: (r) => <StatusPill label={r.used ? 'Used / Revoked' : 'Active'} tone={r.used ? 'neutral' : 'champagne'} />,
    },
    { key: 'expires', label: 'Expires', sortValue: (r) => r.expiresAt, render: (r) => <span className="mono" style={{ fontSize: 12 }}>{formatDateTime(r.expiresAt)}</span> },
    {
      key: 'actions',
      label: 'Actions',
      render: (r) =>
        !r.used ? (
          <button className="btn btn-danger btn-sm" onClick={() => revokeMut.mutate(r.id)}>
            <Ban size={13} /> Revoke
          </button>
        ) : null,
    },
  ];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Users &amp; Pairs</h1>
          <p className="page-desc">
            Manage accounts, inspect device telemetry, remove pairs, and revoke masked reset codes.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          <UserPlus size={15} /> Create User
        </button>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'users', label: 'Users', count: usersQ.data?.users.length },
          { value: 'pairs', label: 'Pairs & Invites', count: pairsQ.data?.pairs.length },
          { value: 'resets', label: 'Password Resets', count: resetsQ.data?.resets.length },
        ]}
      />

      <div className="card">
        {tab === 'users' && (
          <DataTable
            rows={usersQ.data?.users ?? []}
            columns={userCols}
            searchPlaceholder="Filter by name, email, or ID…"
            searchFilter={(u, q) =>
              u.name.toLowerCase().includes(q) ||
              u.email.toLowerCase().includes(q) ||
              u.id.toLowerCase().includes(q)
            }
            emptyText="No users found."
          />
        )}
        {tab === 'pairs' && (
          <DataTable
            rows={pairsQ.data?.pairs ?? []}
            columns={pairCols}
            searchPlaceholder="Filter by email or invite code…"
            searchFilter={(p, q) =>
              p.inviteCode.toLowerCase().includes(q) ||
              p.userAEmail.toLowerCase().includes(q) ||
              p.userBEmail.toLowerCase().includes(q)
            }
            emptyText="No pairs or invites found."
          />
        )}
        {tab === 'resets' && (
          <DataTable
            rows={resetsQ.data?.resets ?? []}
            columns={resetCols}
            searchPlaceholder="Filter by email…"
            searchFilter={(r, q) => r.email.toLowerCase().includes(q)}
            emptyText="No password reset requests."
          />
        )}
      </div>

      <Modal open={createOpen} title="Create User" onClose={() => setCreateOpen(false)}>
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            createMut.mutate();
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div className="field">
            <label className="field-label">Name</label>
            <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          </div>
          <div className="field">
            <label className="field-label">Email</label>
            <input className="input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label className="field-label">Password (min 4 chars)</label>
            <input className="input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} required minLength={4} />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={createMut.isPending}>
              {createMut.isPending ? 'Creating…' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetUser)} title={`Reset Password — ${resetUser?.email ?? ''}`} onClose={() => setResetUser(null)}>
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            resetPassMut.mutate();
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div className="field">
            <label className="field-label">New Password</label>
            <input className="input" type="password" value={resetPass} onChange={(e) => setResetPass(e.target.value)} required minLength={4} autoFocus />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setResetUser(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={resetPassMut.isPending}>
              {resetPassMut.isPending ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </Modal>

      <Drawer open={Boolean(inspectUser)} title={inspectUser?.name || 'User Telemetry'} onClose={() => setInspectUser(null)}>
        {inspectUser && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
            <div className="code-box">{inspectUser.id}</div>
            {[
              ['Email', inspectUser.email],
              ['Created', formatDateTime(inspectUser.createdAt)],
              ['Pair ID', inspectUser.pairId || 'Unpaired'],
              ['Tracking Status', inspectUser.trackingStatus || '—'],
              ['Battery', `${inspectUser.batteryPercent}%${inspectUser.isCharging ? ' (charging)' : ''}`],
              ['Network', inspectUser.networkType || '—'],
              ['Movement', inspectUser.movementStatus || 'unknown'],
              ['Likely Sleeping', inspectUser.isLikelySleeping ? 'Yes (estimated)' : 'No'],
              ['Last Heartbeat', formatDateTime(inspectUser.lastSeenAt)],
            ].map(([k, v]) => (
              <div key={k} className="row-between" style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 8 }}>
                <span style={{ color: 'var(--text-muted)' }}>{k}</span>
                <span className="mono">{v}</span>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'user' ? 'Delete User?' : 'Remove Pair?'}
        message={
          deleteTarget?.kind === 'user'
            ? `Permanently delete ${deleteTarget.label} and cascade-delete their pairs, locations, messages, places, and sleep sessions?`
            : `Permanently remove pair ${deleteTarget?.label} and all associated locations, messages, places, and sleep sessions?`
        }
        confirmLabel="Delete Permanently"
        danger
        loading={deleteMut.isPending}
        onConfirm={() => deleteMut.mutate()}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
