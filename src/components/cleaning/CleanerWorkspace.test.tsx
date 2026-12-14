import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { AppHeader } from "@/components/layout/AppHeader";
import { CleanerWorkspace } from "./CleanerWorkspace";

vi.mock("@/services/ai/cleaning.functions", () => ({ planCleaning: vi.fn(async () => ({ ok: false, code: "rate_limited" })) }));

beforeEach(() => localStorage.clear());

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
  const { container } = render(<LanguageProvider><CleanerWorkspace /></LanguageProvider>);
  const input = container.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(["A,B\n1,2"], "sample.csv", { type: "text/csv" })] } });
  fireEvent.click(screen.getByRole("button", { name: "تنظيف البيانات" }));
  expect(screen.getByRole("dialog", { name: "قبل تنظيف بياناتك" })).toBeInTheDocument();
  expect(screen.queryByText("فحص البيانات")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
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
  expect(screen.queryByRole("heading", { name: "اكتمل تنظيف البيانات!" })).not.toBeInTheDocument();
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
  fireEvent.click(screen.getByText(/مراجعة المشكلات المتبقية/));
  expect(screen.getAllByText(/القيمة مفقودة/)).toHaveLength(30);
  fireEvent.click(screen.getByRole("button", { name: "عرض مزيد من المشكلات" }));
  expect(screen.getAllByText(/القيمة مفقودة/)).toHaveLength(35);
});
