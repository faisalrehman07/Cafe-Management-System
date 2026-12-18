import React, { useEffect, useState } from 'react';
import { Plus, Shield } from 'lucide-react';
import { api, formatIstDateTime } from '../../lib/api';

export default function StaffAdminPage() {
  const [data, setData] = useState<any>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('');

  const [newRoleName, setNewRoleName] = useState('');

  const load = () => {
    api.get<any>('/api/staff/overview').then((d) => {
      setData(d);
      if (!roleId && d.roles?.length > 0) setRoleId(d.roles[0].id);
    });
  };

  useEffect(() => {
    load();
  }, []);

  if (!data) return <div className="text-sm text-cream-300/60">Loading staff & RBAC...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-cream-50 flex items-center gap-2">
          <Shield className="h-7 w-7 text-gold-400" /> Staff, Roles & Audit Logs
        </h1>
        <p className="text-xs text-cream-300/70">Create staff accounts, assign roles, define custom roles, and inspect immutable audit history</p>
      </div>

      {/* Add Staff User */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await api.post('/api/staff/users', { fullName, email, phone, password, roleIds: [roleId] });
          setFullName('');
          setEmail('');
          setPhone('');
          setPassword('');
          load();
        }}
        className="surface-card p-4 grid gap-3 sm:grid-cols-6 text-xs"
      >
        <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" className="input-dark" />
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="input-dark" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="input-dark" />
        <input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 8)" className="input-dark" />
        <select value={roleId} onChange={(e) => setRoleId(e.target.value)} className="input-dark">
          {data.roles.map((r: any) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
        <button type="submit" className="btn-gold text-xs"><Plus className="h-4 w-4" /> Create Staff</button>
      </form>

      {/* Staff Table */}
      <div className="surface-card p-5 overflow-x-auto">
        <h2 className="font-semibold text-cream-50 mb-3">Staff Accounts</h2>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-white/10 text-cream-300/70">
            <tr>
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 pr-3">Email</th>
              <th className="py-2 pr-3">Roles</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {data.users.map((u: any) => (
              <tr key={u.id}>
                <td className="py-2 pr-3 font-semibold text-cream-50">{u.full_name}</td>
                <td className="py-2 pr-3">{u.email}</td>
                <td className="py-2 pr-3">{u.roles.map((r: any) => r.name).join(', ')}</td>
                <td className="py-2 pr-3">{u.is_active ? 'Active' : 'Disabled'}</td>
                <td className="py-2">
                  <button
                    onClick={async () => {
                      await api.patch(`/api/staff/users/${u.id}`, { isActive: !u.is_active });
                      load();
                    }}
                    className="btn-dark !py-1 !px-2 text-[11px]"
                  >
                    {u.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Custom Roles */}
      <div className="surface-card p-5 space-y-3 text-xs">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <h2 className="font-semibold text-sm text-cream-50">Roles ({data.roles.length})</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await api.post('/api/staff/roles', { name: newRoleName, permissionIds: [] });
              setNewRoleName('');
              load();
            }}
            className="flex gap-2"
          >
            <input required value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="New Custom Role" className="input-dark !w-48" />
            <button type="submit" className="btn-outline-gold text-xs">Add Role</button>
          </form>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.roles.map((r: any) => (
            <div key={r.id} className="rounded-xl border border-white/10 bg-obsidian/70 p-3">
              <div className="font-semibold text-gold-400">{r.name}</div>
              <div className="text-[11px] text-cream-300/75 mt-1">{r.description || 'Custom role'}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Logs */}
      <div className="surface-card p-5 space-y-2 text-xs">
        <h2 className="font-semibold text-sm text-cream-50">Recent Audit Trail</h2>
        <div className="max-h-72 overflow-y-auto space-y-1.5">
          {data.auditLogs.map((a: any) => (
            <div key={a.id} className="flex justify-between border-b border-white/10 pb-1.5">
              <span>
                <strong className="text-gold-400">{a.action}</strong> • {a.entity_type} ({a.actor_email || 'system'})
              </span>
              <span className="text-cream-300/60">{formatIstDateTime(a.created_at)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
