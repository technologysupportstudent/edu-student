import { useEffect, useState } from 'react';
import { AlertCircle, Clock3, Loader2, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BakongKHQR, IndividualInfo, khqrData } from 'bakong-khqr';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/context/LanguageContext';

interface PaymentModalProps {
  open: boolean;
  onClose: () => void;
  itemType: 'tool' | 'plan';
  itemId: string | null;
  itemName: string;
  amount: number;
}

interface GeneratedKhqr {
  code: string;
  expiresAt: number;
}

const QR_VALIDITY_MS = 5 * 60 * 1000;

function hasBakongConfiguration(): boolean {
  return Boolean(
    import.meta.env.VITE_BAKONG_ACCOUNT_ID?.trim() &&
      import.meta.env.VITE_BAKONG_MERCHANT_NAME?.trim() &&
      import.meta.env.VITE_BAKONG_MERCHANT_CITY?.trim()
  );
}

function generateKhqr(amount: number, itemType: 'tool' | 'plan', itemId: string | null): GeneratedKhqr {
  const accountId = import.meta.env.VITE_BAKONG_ACCOUNT_ID?.trim();
  const merchantName = import.meta.env.VITE_BAKONG_MERCHANT_NAME?.trim();
  const merchantCity = import.meta.env.VITE_BAKONG_MERCHANT_CITY?.trim();

  if (!accountId || !merchantName || !merchantCity) {
    throw new Error('BAKONG_CONFIGURATION_MISSING');
  }

  const expiresAt = Date.now() + QR_VALIDITY_MS;
  const response = new BakongKHQR().generateIndividual(
    new IndividualInfo(accountId, merchantName, merchantCity, {
      currency: khqrData.currency.usd,
      amount,
      billNumber: `EDU-${itemType}-${itemId ?? 'pro'}-${Date.now()}`,
      storeLabel: 'EDU',
      expirationTimestamp: expiresAt,
    })
  );

  if (response.status.code !== 0 || !response.data?.qr) {
    throw new Error(response.status.message || 'KHQR_GENERATION_FAILED');
  }

  return { code: response.data.qr, expiresAt };
}

export default function PaymentModal({
  open,
  onClose,
  itemType,
  itemId,
  itemName,
  amount,
}: PaymentModalProps) {
  const { session } = useAuth();
  const { t, lang } = useLang();
  const isKm = lang === 'km';
  const merchantNotConfigured = !hasBakongConfiguration();
  const [qr, setQr] = useState<GeneratedKhqr | null>(null);
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setQr(null);
    setError(null);
    setSubmitted(false);
    setNow(Date.now());

    try {
      setQr(generateKhqr(amount, itemType, itemId));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(
        message === 'BAKONG_CONFIGURATION_MISSING'
          ? t('payment.configure')
          : t('payment.qrError')
      );
    }
  }, [open, amount, itemId, itemType, t]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  const secondsRemaining = qr ? Math.max(0, Math.ceil((qr.expiresAt - now) / 1000)) : 0;
  const expired = Boolean(qr && secondsRemaining === 0);

  function regenerateQr() {
    setError(null);
    try {
      setQr(generateKhqr(amount, itemType, itemId));
      setNow(Date.now());
    } catch {
      setError(t('payment.qrError'));
    }
  }

  async function submitPaymentForVerification() {
    setError(null);
    if (!session?.user) {
      setError(t('payment.signIn'));
      return;
    }
    if (!qr || expired) {
      setError(t('payment.expired'));
      return;
    }

    setSubmitting(true);
    try {
      const { error: insertError } = await supabase.from('purchases').insert({
        user_id: session.user.id,
        item_type: itemType,
        item_id: itemType === 'tool' ? itemId : null,
        amount,
        currency: 'USD',
        payment_method: 'KHQR',
        status: 'pending',
      });

      if (insertError) {
        setError(t('payment.submitError'));
        return;
      }

      setSubmitted(true);
    } catch {
      setError(t('payment.submitError'));
    } finally {
      setSubmitting(false);
    }
  }

  const formattedRemaining = `${String(Math.floor(secondsRemaining / 60)).padStart(2, '0')}:${String(
    secondsRemaining % 60
  ).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 animate-fade-in">
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={() => !submitting && onClose()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-title"
        className="relative glass-strong rounded-2xl shadow-glass w-full max-w-md max-h-[90vh] overflow-y-auto p-6 animate-fade-in-up"
      >
        <button
          onClick={onClose}
          disabled={submitting}
          className="absolute top-4 right-4 btn-ghost !p-1.5"
          aria-label={isKm ? 'បិទ' : 'Close'}
        >
          <X className="w-5 h-5" />
        </button>

        {submitted ? (
          <div className="text-center py-8">
            <div className="grid place-items-center w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 mx-auto mb-4">
              <Clock3 className="w-8 h-8" />
            </div>
            <h3 id="payment-title" className="text-xl font-bold">{t('payment.pendingTitle')}</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">{t('payment.pendingDescription')}</p>
            <p className="text-sm font-medium mt-4">{itemName} · ${amount.toFixed(2)}</p>
            <button type="button" onClick={onClose} className="btn-primary w-full mt-6">
              {isKm ? 'បិទ' : 'Close'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-1">
              <div className="grid place-items-center w-10 h-10 rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h3 id="payment-title" className="text-lg font-bold">{t('payment.title')}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">{itemName}</p>
              </div>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl glass mt-4 mb-4">
              <span className="text-sm font-medium">{t('payment.total')}</span>
              <span className="text-2xl font-extrabold bg-gradient-to-r from-brand-600 to-accent-600 bg-clip-text text-transparent">
                ${amount.toFixed(2)}
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-5 text-center">
              {qr && !expired ? (
                <>
                  <QRCodeSVG
                    value={qr.code}
                    size={224}
                    level="M"
                    marginSize={4}
                    className="mx-auto max-w-full h-auto"
                    aria-label={t('payment.qrLabel')}
                  />
                  <div className="inline-flex items-center gap-1.5 mt-4 text-sm font-medium text-slate-600 dark:text-slate-300">
                    <Clock3 className="w-4 h-4" />
                    {t('payment.expiresIn')} {formattedRemaining}
                  </div>
                </>
              ) : (
                <div className="py-7">
                  <QrCode className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
                  {expired ? (
                    <p className="text-sm text-rose-600 dark:text-rose-400 mt-3">{t('payment.expired')}</p>
                  ) : (
                    <div className="flex items-start gap-2 text-left text-sm text-amber-700 dark:text-amber-300 mt-3">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error || t('payment.qrError')}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <p className="text-sm text-slate-500 dark:text-slate-400 text-center mt-4">
              {t('payment.instructions')}
            </p>

            {error && qr && !expired && (
              <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 rounded-lg p-3 mt-4">
                {error}
              </div>
            )}

            {expired || (!qr && !merchantNotConfigured) ? (
              <button type="button" onClick={regenerateQr} className="btn-outline w-full mt-4">
                <RefreshCw className="w-4 h-4" />
                {t('payment.generate')}
              </button>
            ) : qr ? (
              <button
                type="button"
                onClick={submitPaymentForVerification}
                disabled={submitting}
                className="btn-primary w-full mt-4"
              >
                {submitting ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('payment.processing')}
                  </span>
                ) : (
                  <>{t('payment.markPaid')}</>
                )}
              </button>
            ) : null}

            <p className="text-xs text-slate-400 text-center flex items-center justify-center gap-1 mt-4">
              <ShieldCheck className="w-3 h-3" />
              {t('payment.secure')}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
