'use client';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { useState } from 'react';
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  createDialogController,
} from '@/components/liquid-glass/glass-dialog';
import { GlassInput, GlassInputError } from '@/components/liquid-glass/glass-input';
import { Checkbox } from '@/components/liquid-glass/controls/Checkbox';

type ApiError = { error?: { message?: string } };
export type SignInController = ReturnType<typeof createDialogController<void, 'signed-in'>>;
export const createSignIn = () => createDialogController<void, 'signed-in'>();

/**
 * Phone sign-in before holding seats, as a Liquid Glass dialog: a pane rises over the dimmed page,
 * the code is sent and then checked by action buttons whose droplet melts in while they work. The
 * session lands in an httpOnly cookie set by the site's server; this dialog never sees the token.
 * It closes with `'signed-in'`, which is what `controller.open()` resolves to. Outside production the
 * backend returns the code (no SMS provider yet), and the dialog shows it.
 */
export function SignIn({ controller }: { controller: SignInController }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);

  const e164 = () => `+91${phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')}`;

  function reset() {
    setPhone('');
    setCode('');
    setSentTo(null);
    setDevCode(null);
    setError(null);
  }

  async function send() {
    setError(null);
    const to = e164();
    if (!/^\+91[6-9]\d{9}$/.test(to)) {
      setError('Enter a 10-digit Indian mobile number.');
      throw new Error('invalid phone');
    }
    const res = await fetch('/api/auth/otp/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: to }) });
    const body = (await res.json().catch(() => ({}))) as { devCode?: string } & ApiError;
    if (!res.ok) {
      setError(body.error?.message ?? 'Could not send a code. Try again.');
      throw new Error('send failed');
    }
    setDevCode(body.devCode ?? null);
    setSentTo(to);
  }

  async function verify() {
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code.');
      throw new Error('invalid code');
    }
    const res = await fetch('/api/auth/otp/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: sentTo, code, remember }) });
    const body = (await res.json().catch(() => ({}))) as ApiError;
    if (!res.ok) {
      setError(body.error?.message ?? 'That code did not work. Try again.');
      throw new Error('verify failed');
    }
    controller.close({ returnValue: 'signed-in' });
  }

  return (
    <GlassDialog controller={controller} onOpenChangeComplete={(open) => { if (!open) reset(); }} pendingAnnouncement="Please wait">
      <GlassDialogContent className="signin-glass w-[min(26rem,calc(100vw-2rem))]">
        <GlassDialogTitle>{sentTo ? 'Enter the code' : 'Sign in to hold your seats'}</GlassDialogTitle>
        <GlassDialogDescription>
          {sentTo ? `We sent a 6-digit code to ${sentTo}.` : 'Your seats are held for 8 minutes once you sign in.'}
        </GlassDialogDescription>

        <div className="signin-glass__body">
          {!sentTo ? (
            <Field name="phone" invalid={!!error}>
              <FieldLabel className="signin-glass__label">Mobile number</FieldLabel>
              <GlassInput
                type="tel" inputMode="numeric" autoComplete="tel-national" autoFocus
                value={phone} onValueChange={(v) => setPhone(String(v ?? ''))}
                start={<span className="signin-glass__prefix">+91</span>}
                placeholder="98765 43210" maxLength={14} clearLabel="Clear number"
                className="w-full" size="lg"
              />
              <GlassInputError match="customError">{error ?? ''}</GlassInputError>
            </Field>
          ) : (
            <Field name="code" invalid={!!error}>
              <FieldLabel className="signin-glass__label">Code</FieldLabel>
              <GlassInput
                type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6}
                value={code} onValueChange={(v) => setCode(String(v ?? '').replace(/\D/g, ''))}
                placeholder="6 digits" clearLabel="Clear code" className="w-full" size="lg"
              />
              <GlassInputError match="customError">{error ?? ''}</GlassInputError>
            </Field>
          )}
          {error && <p className="signin-glass__error" role="alert">{error}</p>}
          {sentTo && (
            <Checkbox
              label="Keep me signed in on this device"
              description={remember ? 'For 12 hours' : 'Until you close the browser'}
              checked={remember}
              onChange={setRemember}
              theme="dark"
              color="#2f8a3a"
              size="sm"
            />
          )}
          {devCode && <p className="signin-glass__dev">Development mode, no SMS yet: your code is <strong>{devCode}</strong></p>}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose>Cancel</GlassDialogClose>
          {!sentTo ? (
            <GlassActionButton key="send" onAction={send} pendingLabel="Sending" successLabel="Code sent" errorLabel="Try again" material="tinted" className="signin-glass__go">
              Send code
            </GlassActionButton>
          ) : (
            <GlassActionButton key="verify" onAction={verify} pendingLabel="Checking" successLabel="Signed in" errorLabel="Try again" material="tinted" className="signin-glass__go">
              Verify and hold
            </GlassActionButton>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
