import { Check, FileSpreadsheet, LoaderCircle } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageProvider";

const steps = ["cleaner.stepUpload", "cleaner.stepCleaning", "cleaner.stepResults"] as const;
export const stages = ["cleaner.checking", "cleaner.detecting", "cleaner.repairing", "cleaner.verifying", "cleaner.preparing"] as const;
export type Stage = (typeof stages)[number];

export function CleanerStepper({ step }: { step: number }) {
  const { t } = useLanguage();
  return <nav aria-label={t("cleaner.journey")} className="mx-auto mb-6 max-w-3xl sm:mb-9">
    <ol className="cleaner-stepper grid grid-cols-3">
      {steps.map((item, index) => <li key={item} aria-current={step === index ? "step" : undefined} data-state={step === index ? "current" : step > index ? "done" : "pending"}>
        <span className="cleaner-step-mark" aria-hidden>{index < step ? <Check className="size-4" /> : index + 1}</span>
        <span>{t(item)}</span>
      </li>)}
    </ol>
  </nav>;
}

export function CleaningProgress({ stage, name }: { stage: Stage; name: string }) {
  const { t } = useLanguage();
  const current = stages.indexOf(stage);
  return <section className="cleaner-panel mx-auto max-w-2xl overflow-hidden p-5 sm:p-8" aria-live="polite">
    <div className="flex items-start gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
        <FileSpreadsheet className="size-6" aria-hidden />
      </span>
      <div className="min-w-0">
        <h1 className="text-xl font-bold sm:text-2xl">{t("cleaner.stepCleaning")}</h1>
        <p className="mt-1 break-all text-sm text-muted-foreground" dir="auto">{name}</p>
      </div>
    </div>
    <div className="cleaner-progress my-5" role="progressbar" aria-label={t(stage)}><span /></div>
    <ol className="divide-y divide-border">
      {stages.map((item, index) => <li key={item} aria-current={index === current ? "step" : undefined} className={`cleaner-stage flex items-center gap-3 py-3 text-sm sm:text-base ${index === current ? "font-bold text-primary" : "text-muted-foreground"}`}>
        <span className={`cleaner-stage-mark grid size-7 place-items-center rounded-full ${index < current ? "bg-emerald-50 text-emerald-800" : index === current ? "bg-primary/10" : "bg-muted"}`} aria-hidden>
          {index < current ? <Check className="size-4" /> : index === current ? <LoaderCircle className="size-4 motion-safe:animate-spin" /> : <span className="size-1.5 rounded-full bg-current opacity-35" />}
        </span>
        {t(item)}
      </li>)}
    </ol>
  </section>;
}
