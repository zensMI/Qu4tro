import { useState } from 'react';
import { ArrowRight, Check, HardDrive, ShieldCheck, Upload } from 'lucide-react';
import { useT, type TranslationKey } from '../i18n';
import { usePrefs } from '../store/usePrefs';

const STEPS: { icon: typeof Upload; titleKey: TranslationKey; bodyKey: TranslationKey }[] = [
  {
    icon: Upload,
    titleKey: 'onboard.step1.title',
    bodyKey: 'onboard.step1.body',
  },
  {
    icon: HardDrive,
    titleKey: 'onboard.step2.title',
    bodyKey: 'onboard.step2.body',
  },
  {
    icon: ShieldCheck,
    titleKey: 'onboard.step3.title',
    bodyKey: 'onboard.step3.body',
  },
];

export function Onboarding() {
  const onboarded = usePrefs((s) => s.onboarded);
  const setOnboarded = usePrefs((s) => s.setOnboarded);
  const [step, setStep] = useState(0);
  const t = useT();

  if (onboarded) return null;

  const current = STEPS[step];
  const Icon = current.icon;
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4 py-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0284C7]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 id="onboarding-title" className="mt-3 text-lg font-semibold text-slate-900">
          {t(current.titleKey)}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{t(current.bodyKey)}</p>

        <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
          {STEPS.map((_, index) => (
            <span
              key={index}
              className={`h-1.5 w-6 rounded-full ${
                index <= step ? 'bg-[#0284C7]' : 'bg-slate-200'
              }`}
            />
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setOnboarded(true)}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            {t('onboard.skip')}
          </button>
          <button
            type="button"
            onClick={() => (last ? setOnboarded(true) : setStep(step + 1))}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0369A1] cursor-pointer"
          >
            {last ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                {t('onboard.start')}
              </>
            ) : (
              <>
                {t('onboard.next')}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
