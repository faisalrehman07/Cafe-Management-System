import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
      navigate('/admin');
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-obsidian flex items-center justify-center p-4 relative">
      <div className="w-full max-w-md surface-card-gold p-7 space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gold-500/15 border border-gold-500/40 text-gold-400">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-3xl font-bold text-cream-50">Staff & Owner Login</h1>
          <p className="mt-1 text-xs text-cream-300">Taste of Rebellion&apos;s Operations Platform</p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-cream-200">Email Address</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@tasteofrebellions.in"
              className="input-dark mt-1"
            />
          </div>
          <div>
            <label className="text-xs text-cream-200">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-dark mt-1"
            />
          </div>
          <button type="submit" disabled={loading} className="btn-gold w-full">
            {loading ? 'Signing in...' : 'Sign In to Workspace'}
          </button>
        </form>

        <div className="text-center text-xs text-cream-300">
          <Link to="/" className="hover:text-gold-400">
            ← Back to Public Website
          </Link>
        </div>
      </div>
    </div>
  );
}
