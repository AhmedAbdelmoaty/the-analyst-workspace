# The Analyst Workspace

# Project: The Analyst — AI Data Analyst

Create a professional, minimal, deployment-ready foundation for an AI-powered business data analysis web application.

## Product Vision

The application will allow users to upload Excel or CSV datasets, understand their data, generate interactive dashboards, and receive evidence-based AI insights that support business decisions.

This is a professional analytics product, not a chatbot or a marketing landing page.

## 1. Technical Foundation

- Use Lovable's current native TypeScript stack and standard architecture.
- Maintain compatibility with Lovable hosting, GitHub synchronization, and external local development through Codex.
- Use a clean, modular, maintainable project structure.
- Keep the application ready for future secure server-side API integration using Lovable's supported native runtime.
- Do not introduce Python, Render, external servers, unnecessary databases, or unnecessary dependencies.
- Do not integrate any AI provider, request API keys, or enable Lovable AI at this stage.
- Keep UI components, localization, data processing, and future AI services logically separated.
- Do not implement placeholder backend services or simulated AI responses.

## 2. Brand Identity

- Product name: The Analyst — AI Data Analyst.
- Primary brand color: #A61E25.
- White and subtle light-gray backgrounds.
- Poppins typography for English.
- Cairo typography for Arabic.
- Clean, premium, professional business analytics aesthetic.
- Use the brand color selectively for primary actions and important elements.
- Avoid gradients, glowing effects, excessive shadows, oversized rounded cards, and decorative clutter.
- Use a clean text-based brand header until official logo assets are provided. Do not invent a new logo.

## 3. Language and Localization

- Support English and Arabic.
- English is the default language.
- Include a compact EN / AR language switcher.
- Implement a centralized translation dictionary.
- Apply proper LTR and RTL layouts.
- Ensure alignment, icons, text, and spacing work correctly in both languages.
- Keep the selected language available for future AI responses and insights.
- Do not duplicate pages or application logic for different languages.

## 4. Initial User Interface

Create one clean application workspace containing:

- A compact header with the product name and language switcher.
- Main headline: "Turn your data into decisions."
- Arabic headline: "حوّل بياناتك إلى قرارات."
- A short supporting description.
- A professional drag-and-drop file upload area.
- A Browse Files action with native file selection.
- Clearly displayed supported formats: XLSX and CSV.
- Display the selected file name and allow the user to remove or replace it.
- A clear future analysis action, disabled until the analysis engine is implemented.

Do not generate mock dashboards, fake metrics, sample AI insights, chat interfaces, or additional pages.

## 5. Responsive Layout and Space Efficiency

Treat desktop and mobile experiences as equally important.

- Use a centered upload workspace with a maximum content width of approximately 900px.
- Prepare reusable layout styles for a future analytics dashboard with a maximum width of approximately 1440px.
- Make widths fluid and responsive rather than relying on rigid dimensions.
- Use approximately 20–24px desktop padding and 12–16px mobile padding.
- Use a consistent spacing system: 4, 8, 12, 16, and 24px.
- Avoid excessive whitespace, oversized hero sections, unnecessary vertical gaps, and oversized cards.
- Keep the primary workflow visible and accessible.
- Do not use fixed viewport heights that cause clipping or unnecessary blank space.
- Prevent horizontal page overflow.
- Ensure accessible contrast and mobile-friendly touch targets.
- Prepare reusable responsive components for future KPI cards, charts, data tables, filters, and insight panels without rendering fake analytical content.
- Verify layouts at 360px, 390px, 768px, 1024px, 1440px, and 1920px screen widths.

## 6. Future Product Architecture

Keep the foundation compatible with the following planned workflow:

File Upload → Data Validation → Data Understanding → Analytical Calculations → Interactive Dashboard → AI Insights.

The analysis engine will use deterministic TypeScript calculations. AI will interpret verified analytical results rather than invent numerical values.

Future AI integration will use a secure server-side provider interface, initially supporting Groq, with the option to integrate other providers later.

Do not implement these future features yet.

## 7. Acceptance Criteria

- The application builds successfully.
- The preview loads without runtime errors.
- English and Arabic switching works correctly.
- Desktop and mobile layouts are clean and responsive.
- File selection, replacement, and removal work correctly.
- No fake analysis results or misleading success messages are displayed.
- No API keys or unnecessary cloud integrations are required.
- The project is ready for GitHub synchronization and subsequent development through Codex.

Prioritize professional design, simplicity, reliable deployment, maintainability, and efficient use of screen space.

Build only this foundation. The full analysis engine, secure AI integration, dashboards, and analytical reasoning will be implemented and tested through Codex.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ddf3d744-e545-4ed4-a007-f670cc4b1d41).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
