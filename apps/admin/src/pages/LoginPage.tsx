import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ArrowRight } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const navigate = useNavigate();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiFetch('/login', {
        method: 'POST',
        body: JSON.stringify({ secret }),
      });
      onSuccess();
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('Too many attempts. Please wait 15 minutes and try again.');
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the server.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="row" style={{ marginBottom: 18 }}>
          <img
            src="/admin/brand-icon.png"
            alt="Beside"
            className="brand-mark"
            style={{ width: 46, height: 46, objectFit: 'cover', border: '1px solid rgba(240,138,157,0.35)' }}
          />
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>
              Beside Admin
            </h1>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Authenticated Operations Console
            </div>
          </div>
        </div>

        <p style={{ margin: '0 0 20px', color: 'var(--text-secondary)', fontSize: 13 }}>
          Enter your administrator secret to manage users, releases, OTA bundles, and server diagnostics.
        </p>

        {error && (
          <div
            role="alert"
            style={{
              background: 'var(--accent-danger-soft)',
              border: '1px solid rgba(232,124,136,0.45)',
              color: 'var(--accent-danger)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              fontSize: 13,
              marginBottom: 16,
            }}
          >
            {error}
          </div>
        )}

        <div className="field" style={{ marginBottom: 20 }}>
          <label className="field-label" htmlFor="admin-secret">
            Admin Secret
          </label>
          <div style={{ position: 'relative' }}>
            <Lock
              size={15}
              color="var(--text-muted)"
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              id="admin-secret"
              type="password"
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="Enter ADMIN_SECRET…"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
              autoFocus
            />
          </div>
        </div>

        <button className="btn btn-primary" style={{ width: '100%', padding: '12px 16px' }} disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in to Console'}
          {!loading && <ArrowRight size={16} />}
        </button>
      </form>
    </div>
  );
}
