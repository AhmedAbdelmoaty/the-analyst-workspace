import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { FileSpreadsheet, UploadCloud, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FILE_INPUT_ACCEPT, SUPPORTED_FORMATS, formatFileSize } from "@/data/file-validation";
import { useLanguage } from "@/i18n/LanguageProvider";
import { cn } from "@/lib/utils";

interface FileDropzoneProps {
  file: File | null;
  /** Called with the file the user dropped or picked; the parent validates it. */
  onFileSelected: (file: File) => void;
  onFileRemoved: () => void;
  errorMessage: string | null;
}

export function FileDropzone({
  file,
  onFileSelected,
  onFileRemoved,
  errorMessage,
}: FileDropzoneProps) {
  const { t, locale } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  const openPicker = () => inputRef.current?.click();

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) onFileSelected(dropped);
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        data-testid="file-dropzone"
        onDragEnter={(event) => {
          event.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={handleDrop}
        className={cn(
          "rounded-xl border border-dashed transition-colors",
          dragging ? "border-primary bg-primary/5" : "border-input bg-muted/45",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={FILE_INPUT_ACCEPT}
          aria-label={t("upload.inputLabel")}
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            // Reset so picking the same file again still fires a change.
            event.target.value = "";
            if (picked) onFileSelected(picked);
          }}
        />

        {file ? (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent text-primary">
              <FileSpreadsheet className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{t("file.selectedLabel")}</p>
              <p className="truncate text-sm font-medium text-foreground" dir="auto" title={file.name}>
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground">{formatFileSize(file.size, locale)}</p>
            </div>
            <div className="col-span-2 flex gap-2 sm:col-span-1">
              <Button
                type="button"
                variant="outline"
                className="h-11 flex-1 sm:h-9 sm:flex-none"
                onClick={openPicker}
              >
                {t("file.replace")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-11 flex-1 text-muted-foreground hover:text-foreground sm:h-9 sm:flex-none"
                onClick={onFileRemoved}
              >
                <X className="size-4" aria-hidden />
                {t("file.remove")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 px-4 py-7 text-center sm:py-10">
            <span className="flex size-12 items-center justify-center rounded-xl bg-white text-primary shadow-sm">
              <UploadCloud className="size-6" aria-hidden />
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground sm:text-base">
                {dragging ? t("upload.dropActive") : t("upload.title")}
              </p>
              <p className="text-xs text-muted-foreground">{t("upload.or")}</p>
            </div>
            <Button type="button" variant="outline" className="h-11 px-4 sm:h-10" onClick={openPicker}>
              {t("upload.browse")}
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t("upload.formatsLabel")}</span>
        <ul className="flex items-center gap-1" dir="ltr">
          {SUPPORTED_FORMATS.map((format) => (
            <li
              key={format.extension}
              className="rounded-sm border border-border bg-card px-2 py-0.5 font-medium text-foreground"
            >
              {format.label}
            </li>
          ))}
        </ul>
      </div>

      {errorMessage ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
