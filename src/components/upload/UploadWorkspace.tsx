import { useState } from "react";

import { Button } from "@/components/ui/button";
import { validateDataFile, type FileRejectionReason } from "@/data/file-validation";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

import { FileDropzone } from "./FileDropzone";

const REJECTION_MESSAGES: Record<FileRejectionReason, TranslationKey> = {
  "unsupported-format": "error.unsupportedFormat",
  "empty-file": "error.emptyFile",
};

export function UploadWorkspace() {
  const { t } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  // Stored as a reason, not text, so the message follows the selected language.
  const [rejection, setRejection] = useState<FileRejectionReason | null>(null);

  const handleFileSelected = (candidate: File) => {
    const result = validateDataFile(candidate);
    if (result.ok) {
      setFile(candidate);
      setRejection(null);
    } else {
      // A rejected file never replaces a valid one that is already selected.
      setRejection(result.reason);
    }
  };

  return (
    <section className="rounded-lg border border-border bg-card p-3 sm:p-4">
      <FileDropzone
        file={file}
        onFileSelected={handleFileSelected}
        onFileRemoved={() => {
          setFile(null);
          setRejection(null);
        }}
        errorMessage={rejection ? t(REJECTION_MESSAGES[rejection]) : null}
      />

      <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:gap-3">
        {/* Disabled until the analysis engine exists; no simulated results. */}
        <Button
          type="button"
          disabled
          aria-describedby="analysis-status"
          className="h-11 w-full px-4 sm:h-10 sm:w-auto"
        >
          {t("analysis.action")}
        </Button>
        <p id="analysis-status" className="text-xs text-muted-foreground sm:text-sm">
          {t("analysis.unavailable")}
        </p>
      </div>
    </section>
  );
}
