import React from 'react';
import { X } from 'lucide-react';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-[#ddd6c7] bg-white p-4 shadow-[0_1px_2px_rgba(26,34,30,0.04)] ${className}`}
    >
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue';
}) {
  const styles = {
    neutral: 'bg-[#f0ece2] text-[#3a4741]',
    green: 'bg-[#e6f0eb] text-[#1b4332]',
    amber: 'bg-[#fef3c7] text-[#92400e]',
    red: 'bg-[#fee2e2] text-[#991b1b]',
    blue: 'bg-[#dbeafe] text-[#1e40af]',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles}`}>
      {children}
    </span>
  );
}

export function PrimaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`tap-target inline-flex items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#143326] active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`tap-target inline-flex items-center justify-center gap-2 rounded-xl border border-[#c9c0ad] bg-white px-4 py-2.5 text-sm font-semibold text-[#1a221e] transition hover:bg-[#f0ece2] active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function FieldLabel({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-semibold text-[#3a4741]">{label}</span>
      {children}
      {hint && <span className="block text-xs text-[#64746d]">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'tap-target w-full rounded-xl border border-[#cfc7b4] bg-white px-3.5 py-2.5 text-sm text-[#1a221e] placeholder:text-[#7c8882] focus:border-[#1b4332] focus:outline-none focus:ring-2 focus:ring-[#1b4332]/20';

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-[#f8f6f0] p-5 shadow-xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#1a221e]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="tap-target flex h-10 w-10 items-center justify-center rounded-full border border-[#ddd6c7] bg-white text-[#1a221e] hover:bg-[#f0ece2]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
