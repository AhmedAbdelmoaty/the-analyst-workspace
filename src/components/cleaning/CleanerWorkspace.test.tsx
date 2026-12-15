import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { AppHeader } from "@/components/layout/AppHeader";
import { CleanerWorkspace } from "./CleanerWorkspace";
import { planCleaning } from "@/services/ai/cleaning.functions";

vi.mock("@/services/ai/cleaning.functions", () => ({ planCleaning: vi.fn(async () => ({ ok: false, code: "rate_limited" })) }));

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); localStorage.setItem("the-analyst.cleaning-privacy-v1", "accepted"); });

it("opens in Arabic with only the cleaning workflow and switches cleanly to English", () => {
  render(<LanguageProvider><AppHeader /><CleanerWorkspace /></LanguageProvider>);
  expect(screen.getByRole("heading", { name: "بياناتك، جاهزة للتحليل." })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تنظيف البيانات" })).toBeDisabled();
  expect(screen.getByText("The Analyst")).toBeInTheDocument();
  expect(document.documentElement.dir).toBe("rtl");
  expect(screen.queryByText(/Groq|AI Data Cleaner|لوحة التحليل|Analytical dashboard/)).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "English" }));
  expect(screen.getByRole("heading", { name: "Your data, ready for analysis." })).toBeInTheDocument();
  expect(document.documentElement.dir).toBe("ltr");
});

it("asks for first-use authorization before external processing", () => {
  localStorage.clear();
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  expect(screen.getByRole("heading", { name: "قبل تنظيف بياناتك" })).toBeInTheDocument();
  expect(container.querySelector('input[type="file"]')).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "متابعة" }));
  expect(container.querySelector('input[type="file"]')).not.toBeNull();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("marks the result partial and keeps download available when planning fails", async () => {
  localStorage.setItem("the-analyst.cleaning-privacy-v1", "accepted");
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const csv = "City,Amount\nCairo,10\nGiza,20\nAlex,30";
  const file = new File([csv], "sample.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "تنظيف البيانات" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "اكتمل التنظيف جزئيًا." })).toBeInTheDocument(), { timeout: 5000 });
  expect(screen.getByRole("button", { name: "تحميل ملف Excel بعد التنظيف" })).toBeEnabled();
  expect(screen.queryByRole("heading", { name: "اكتمل فحص بياناتك!" })).not.toBeInTheDocument();
});

it("prevents duplicate planning from repeated clicks", async () => {
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const csv = "City,Amount\nCairo,10\nGiza,20\nAlex,30";
  const file = new File([csv], "one.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  const button = screen.getByRole("button", { name: "تنظيف البيانات" });
  fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("heading", { name: "اكتمل التنظيف جزئيًا." })).toBeInTheDocument(), { timeout: 5000 });
  expect(planCleaning).toHaveBeenCalledTimes(1);
});

it("keeps progress indeterminate on the real detection stage while planning is pending", async () => {
  let finish!: (value: Awaited<ReturnType<typeof planCleaning>>) => void;
  vi.mocked(planCleaning).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const csv = "City,Amount\nCairo,10\nGiza,20\nAlex,30";
  const file = new File([csv], "pending.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "تنظيف البيانات" }));
  await waitFor(() => expect(planCleaning).toHaveBeenCalledTimes(1));
  const progress = screen.getByRole("progressbar", { name: "اكتشاف المشكلات" });
  expect(progress).not.toHaveAttribute("aria-valuenow");
  expect(screen.getByText("pending.csv")).toBeInTheDocument();
  finish({ ok: false, code: "rate_limited" });
  expect(await screen.findByRole("heading", { name: "اكتمل التنظيف جزئيًا." })).toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});

it("makes every remaining issue reachable from review", async () => {
  localStorage.setItem("the-analyst.cleaning-privacy-v1", "accepted");
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const csv = ["Record,Amount", "A,10", "B,20", ...Array.from({ length: 35 }, (_, i) => `R${i + 1},`)].join("\n");
  const file = new File([csv], "review.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "تنظيف البيانات" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "اكتمل التنظيف جزئيًا." })).toBeInTheDocument(), { timeout: 5000 });
  fireEvent.click(screen.getByRole("button", { name: /مشكلات غير محسومة/ }));
  const explanation = screen.getByText(/القيمة مفقودة/, { selector: "span" });
  fireEvent.click(explanation.closest("summary")!);
  expect(screen.getAllByRole("row")).toHaveLength(9);
  for (let page = 0; page < 4; page++) fireEvent.click(screen.getByRole("button", { name: "التالي" }));
  expect(screen.getAllByRole("row")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "الإبقاء على القيم الأصلية للمجموعة" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "التراجع عن آخر قرار" })).toBeInTheDocument());
  expect(screen.getByRole("heading", { name: "مشكلات غير محسومة" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "العودة إلى الملف النظيف" }));
  expect(screen.getByRole("button", { name: /35.*مشكلات غير محسومة/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تحميل ملف Excel بعد التنظيف" })).toBeEnabled();
});

it("approves a group of exact duplicates, leaves an exception, and undoes the actual export state", async () => {
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const csv = "Record ID,Reading\n001,10\n002,20\n003,30\n001,10\n002,20";
  const file = new File([csv], "group.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "تنظيف البيانات" }));
  fireEvent.click(await screen.findByRole("button", { name: /2.*حلول مقترحة/ }));
  fireEvent.click(screen.getByText("سجلات متطابقة").closest("summary")!);
  fireEvent.click(screen.getByRole("checkbox", { name: "تضمين 6" }));
  fireEvent.click(screen.getByRole("button", { name: "اعتماد الاقتراح للمجموعة" }));
  fireEvent.click(await screen.findByRole("button", { name: "التراجع عن آخر قرار" }));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "تضمين 5" })).toBeEnabled());
  expect(screen.getByRole("checkbox", { name: "تضمين 6" })).not.toBeChecked();
  expect(planCleaning).toHaveBeenCalledTimes(1);
});
