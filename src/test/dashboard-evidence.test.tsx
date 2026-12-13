import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AnalyticsDashboard } from "@/components/dashboard/AnalyticsDashboard";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { analyzeSheet } from "@/analysis/engine";
import { executePlan, fallbackPlan, validatePlan } from "@/analysis/plan";
import type { AnalyticalPlan } from "@/analysis/plan";

it("shows the execution snapshot and hides insights after a filter changes", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const sheet = {
    name: "Data",
    rows: [
      ["Amount", "Group"],
      [1, "A"],
      [2, "B"],
    ],
  };
  const plan: AnalyticalPlan = {
    domain: "General",
    rowGrain: "record",
    measure: "Amount",
    dimension: "Group",
    aggregation: "sum",
    semantics: "additive",
    derived: null,
    indicators: [],
    visualizations: ["category", "distribution"],
    questions: [],
    clarification: null,
  };
  const initialResult = analyzeSheet(
    sheet,
    {},
    {
      semantics: { Amount: "additive" },
      measure: "Amount",
      dimension: "Group",
      aggregation: "sum",
    },
  );
  const findingId = initialResult.numeric[0]!.evidenceId;
  render(
    <LanguageProvider>
      <AnalyticsDashboard
        sheet={sheet}
        initialResult={initialResult}
        fileName="Data.csv"
        sheetNames={["Data"]}
        sheetIndex={0}
        onSheet={() => {}}
        onReplace={() => {}}
        onRefine={() => {}}
        initialPlan={plan}
        initialInsights={{
          summary: "Initial finding",
          findings: [
            {
              evidenceId: findingId,
              observation: "distribution",
              hypothesis: null,
              nextStep: "Investigate",
            },
          ],
          limitations: [],
        }}
        insightsLanguage="en"
        aiIssue={null}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText("Initial finding")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Category filter"), { target: { value: "A" } });
  expect(screen.queryByText("Initial finding")).not.toBeInTheDocument();
  expect(screen.getByText(/Insights reflect the initial analysis/)).toBeInTheDocument();
});

it("renders a local derived total and updates it with the category filter", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const sheet = { name: "Orders", rows: [
    ["Quantity", "Unit Price", "Group"], [2, 5, "A"], [3, 7, "B"],
  ] };
  const profile = analyzeSheet(sheet);
  const plan = validatePlan(fallbackPlan(profile), profile);
  const executed = executePlan(sheet, plan, profile);
  render(
    <LanguageProvider>
      <AnalyticsDashboard sheet={executed.sheet} sourceSheet={sheet} initialResult={executed.result}
        fileName="orders.csv" sheetNames={["Orders"]} sheetIndex={0} onSheet={() => {}}
        onReplace={() => {}} onRefine={() => {}} initialPlan={plan}
        initialInsights={null} insightsLanguage="en" aiIssue={null} />
    </LanguageProvider>,
  );
  const kpi = screen.getByText("Quantity × Unit Price · Sum").parentElement;
  expect(kpi?.textContent).toContain("31");
  fireEvent.change(screen.getByLabelText("Category filter"), { target: { value: "A" } });
  expect(kpi?.textContent).toContain("10");
  expect(kpi?.textContent).not.toContain("31");
  const classification = screen.getByText("Column classifications").closest("details");
  const quantityKind = classification?.querySelector("select");
  expect(quantityKind).not.toBeNull();
  fireEvent.change(quantityKind!, { target: { value: "identifier" } });
  expect(screen.queryByText("Quantity × Unit Price · Sum")).not.toBeInTheDocument();
  expect(sheet.rows[1]?.[0]).toBe(2);
});

it("keeps a validated aggregate margin KPI when the dashboard is filtered", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const sheet = { name: "Finance", rows: [
    ["Revenue USD", "Profit USD", "Region"],
    [100, 20, "North"], [200, 80, "South"],
  ] };
  const profile = analyzeSheet(sheet);
  const plan: AnalyticalPlan = {
    domain: "Finance", rowGrain: "one record", measure: "Revenue USD", dimension: "Region",
    aggregation: "sum", semantics: "additive", indicators: [], visualizations: ["category"],
    derived: { name: "Profit margin", level: "aggregate", scale: "percent",
      operation: "divide", left: "Profit USD", right: "Revenue USD" },
    questions: [], clarification: null,
  };
  const executed = executePlan(sheet, validatePlan(plan, profile), profile);
  render(<LanguageProvider><AnalyticsDashboard sheet={executed.sheet} initialResult={executed.result}
    fileName="finance.csv" sheetNames={["Finance"]} sheetIndex={0} onSheet={() => {}}
    onReplace={() => {}} onRefine={() => {}} initialPlan={plan} initialInsights={null}
    insightsLanguage="en" aiIssue={null} /></LanguageProvider>);
  const kpi = screen.getByText("Profit margin (%)").parentElement;
  expect(kpi?.textContent).toContain("33.33");
  fireEvent.change(screen.getByLabelText("Category filter"), { target: { value: "North" } });
  expect(kpi?.textContent).toContain("20");
});

it("offers reanalysis after a localized AI failure", () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const sheet = { name: "Data", rows: [["Value"], [1], [2]] };
  const onRefine = vi.fn();
  render(<LanguageProvider><AnalyticsDashboard sheet={sheet} initialResult={analyzeSheet(sheet)}
    fileName="data.csv" sheetNames={["Data"]} sheetIndex={0} onSheet={() => {}}
    onReplace={() => {}} onRefine={onRefine} initialPlan={null} initialInsights={null}
    insightsLanguage="en" aiIssue="error.aiRateLimit" /></LanguageProvider>);
  expect(screen.getByText("AI is busy. Please try again shortly.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add context and analyze again" }));
  expect(onRefine).toHaveBeenCalledOnce();
});
