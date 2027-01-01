import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Card, PrimaryButton, inputCls } from './ui';
import { APP_NAME, APP_NAME_TA } from '../config/app';
import { verifyPin } from '../modules/crypto';

export function LockScreen({
  pinHash,
  pinSalt,
  pinIterations,
  onUnlock,
}: {
  pinHash: string;
  pinSalt: string;
  pinIterations?: number;
  onUnlock: () => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyPin(pin, pinHash, pinSalt, pinIterations);
    if (ok) {
      setError('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f1f5f3] p-4">
      <Card className="w-full max-w-sm space-y-4 p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1b4332] text-white">
          <Lock className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[#1a221e]">{APP_NAME}</h1>
          <p className="text-sm text-[#4b5a53]">{APP_NAME_TA}</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Enter PIN"
            className={`${inputCls} text-center text-lg tracking-widest`}
            autoFocus
          />
          {error && <p className="text-xs font-semibold text-[#991b1b]">{error}</p>}
          <PrimaryButton type="submit" className="w-full">
            Unlock
          </PrimaryButton>
        </form>
      </Card>
    </div>
  );
}
