'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import api from '../../../lib/api';
import { useAuthStore } from '../../../store/authStore';
import { firstNameFromFullName } from '../../../lib/userDisplay';

type ChallengeName = 'NEW_PASSWORD_REQUIRED' | 'SOFTWARE_TOKEN_MFA' | 'EMAIL_OTP' | 'SMS_MFA';

interface Challenge {
  challenge: ChallengeName;
  session: string;
  username: string;
  destination?: string;
}

interface Session {
  access_token: string;
  user: { id: string; fullName: string; email: string; role: 'student' | 'admin'; nic?: string };
}

type StepResponse = Session | Challenge;

const CODE_PROMPTS: Record<Exclude<ChallengeName, 'NEW_PASSWORD_REQUIRED'>, (dest?: string) => string> = {
  SOFTWARE_TOKEN_MFA: () => 'Enter the 6-digit code from your authenticator app.',
  EMAIL_OTP: (dest) => `Enter the code we emailed${dest ? ` to ${dest}` : ''}.`,
  SMS_MFA: (dest) => `Enter the code we texted${dest ? ` to ${dest}` : ''}.`,
};

function errorMessage(err: any, fallback: string): string {
  const msg = err?.response?.data?.message;
  return Array.isArray(msg) ? msg[0] : msg || fallback;
}

export default function AdminLoginPage() {
  const router = useRouter();
  const { user, setAuth, initAuth } = useAuthStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [answer, setAnswer] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { initAuth(); }, [initAuth]);

  useEffect(() => {
    if (user) router.replace(user.role === 'admin' ? '/admin' : '/dashboard');
  }, [user, router]);

  const handleStep = (data: StepResponse) => {
    if ('access_token' in data) {
      setAuth(data.user, data.access_token);
      toast.success(`Welcome back, ${firstNameFromFullName(data.user.fullName)}!`);
      return; // The effect above redirects once the user is set.
    }
    setChallenge(data);
    setAnswer('');
    setConfirmPassword('');
  };

  const restart = () => {
    setChallenge(null);
    setAnswer('');
    setConfirmPassword('');
    setPassword('');
  };

  const submitCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) { toast.error('Please fill all fields'); return; }
    setLoading(true);
    try {
      const { data } = await api.post<StepResponse>('/auth/admin/login', { email, password });
      handleStep(data);
    } catch (err: any) {
      toast.error(errorMessage(err, 'Invalid credentials'));
    } finally {
      setLoading(false);
    }
  };

  const submitChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    if (!answer.trim()) { toast.error('Please fill all fields'); return; }
    if (challenge.challenge === 'NEW_PASSWORD_REQUIRED' && answer !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.post<StepResponse>('/auth/admin/challenge', {
        challenge: challenge.challenge,
        session: challenge.session,
        username: challenge.username,
        answer: challenge.challenge === 'NEW_PASSWORD_REQUIRED' ? answer : answer.trim(),
      });
      handleStep(data);
    } catch (err: any) {
      const status = err?.response?.status;
      toast.error(errorMessage(err, 'Verification failed'));
      // Session expired or invalid: Cognito sessions can't be reused, start over.
      if (status === 401) restart();
    } finally {
      setLoading(false);
    }
  };

  const isNewPassword = challenge?.challenge === 'NEW_PASSWORD_REQUIRED';

  // Signed in: replace the form while the next page loads, so it doesn't look stuck.
  if (user) {
    return (
      <div role="status" className="min-h-screen flex flex-col items-center justify-center gap-4 bg-white">
        <span className="w-10 h-10 border-4 rounded-full animate-spin border-slate-200 border-t-[#F57C20]" />
        <p className="text-sm font-semibold text-2">Signed in. Opening your dashboard…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-white">
      <div className="w-full max-w-md">
        <Link href="/" className="inline-flex items-center mb-8">
          <span className="font-black text-xl text-1" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Online<span className="gradient-text">PHYSICS</span>
          </span>
        </Link>

        <div className="card p-8">
          <div className="mb-7 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface-2 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#F57C20]" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-1" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                {!challenge ? 'Admin sign in' : isNewPassword ? 'Set a new password' : 'Verify it’s you'}
              </h1>
              <p className="text-sm text-3 mt-1">
                {!challenge
                  ? 'Restricted to OnlinePHYSICS administrators.'
                  : isNewPassword
                    ? 'Your account requires a new password before you can continue.'
                    : CODE_PROMPTS[challenge.challenge as Exclude<ChallengeName, 'NEW_PASSWORD_REQUIRED'>](challenge.destination)}
              </p>
            </div>
          </div>

          {!challenge ? (
            <form onSubmit={submitCredentials} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-2 mb-1.5">Email address</label>
                <div className="relative">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-surface-2 flex items-center justify-center">
                    <Mail className="w-4 h-4 text-[#F57C20]" />
                  </div>
                  <input
                    type="email" value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input pl-14"
                    placeholder="admin@example.com"
                    autoComplete="username"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-2 mb-1.5">Password</label>
                <div className="relative">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-surface-2 flex items-center justify-center">
                    <Lock className="w-4 h-4 text-[#F57C20]" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'} value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input pl-14 pr-12"
                    placeholder="Enter your password"
                    autoComplete="current-password"
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-surface-2 flex items-center justify-center text-3 hover:text-2 transition-colors">
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <SubmitButton loading={loading} label="Sign In" />
            </form>
          ) : (
            <form onSubmit={submitChallenge} className="space-y-4">
              {isNewPassword ? (
                <>
                  <PasswordField label="New password" value={answer} onChange={setAnswer} autoComplete="new-password" />
                  <PasswordField label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" />
                </>
              ) : (
                <div>
                  <label className="block text-sm font-semibold text-2 mb-1.5">Verification code</label>
                  <div className="relative">
                    <div className="absolute left-3.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-surface-2 flex items-center justify-center">
                      <KeyRound className="w-4 h-4 text-[#F57C20]" />
                    </div>
                    <input
                      type="text" value={answer}
                      onChange={(e) => setAnswer(e.target.value)}
                      className="input pl-14 tracking-[0.3em]"
                      placeholder="123456"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      autoFocus
                    />
                  </div>
                </div>
              )}

              <SubmitButton loading={loading} label={isNewPassword ? 'Set password' : 'Verify'} />

              <button type="button" onClick={restart}
                className="w-full text-sm text-3 hover:text-2 font-semibold">
                Start over
              </button>
            </form>
          )}

          <div className="mt-6 text-center">
            <Link href="/auth/login"
              className="text-sm text-[#F57C20] font-semibold hover:underline inline-flex items-center justify-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              Student sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function SubmitButton({ loading, label }: { loading: boolean; label: string }) {
  return (
    <button type="submit" disabled={loading}
      className="btn-primary w-full py-3.5 mt-2 disabled:opacity-60 disabled:cursor-not-allowed text-base">
      {loading
        ? <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        : <><span>{label}</span><ArrowRight className="w-4 h-4" /></>}
    </button>
  );
}

function PasswordField({ label, value, onChange, autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: string;
}) {
  return (
    <div>
      <label className="block text-sm font-semibold text-2 mb-1.5">{label}</label>
      <div className="relative">
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-surface-2 flex items-center justify-center">
          <Lock className="w-4 h-4 text-[#F57C20]" />
        </div>
        <input
          type="password" value={value}
          onChange={(e) => onChange(e.target.value)}
          className="input pl-14"
          autoComplete={autoComplete}
        />
      </div>
    </div>
  );
}
