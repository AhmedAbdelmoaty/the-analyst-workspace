import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AnalyticsDashboard } from "@/components/dashboard/AnalyticsDashboard";
import { LanguageProvider } from "@/i18n/LanguageProvider";
import { analyzeSheet } from "@/analysis/engine";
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
              statement: "A pattern is visible",
              hypothesis: null,
              nextStep: "Investigate",
            },
          ],
          limitations: [],
        }}
        insightsLanguage="en"
        aiIssue={false}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText("Initial finding")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Category filter"), { target: { value: "A" } });
  expect(screen.queryByText("Initial finding")).not.toBeInTheDocument();
  expect(screen.getByText(/Insights reflect the initial analysis/)).toBeInTheDocument();
});
