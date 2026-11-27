import { BRAND_LINE } from '@/lib/config';

/** Small centred company line shown at the bottom of Splash, Welcome, Login and Profile. */
export function BrandLine({ className = '' }: { className?: string }) {
  return <p className={`text-center text-[12px] leading-4 text-muted ${className}`}>{BRAND_LINE}</p>;
}

/** "9876543210" or "+919876543210" -> "+91 98xxx xxx10". Returns '' when there is no usable number. */
export function maskMobile(mobile: string | undefined | null): string {
  const d = String(mobile ?? '').replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 2)}xxx xxx${d.slice(8)}` : '';
}

export default BrandLine;
