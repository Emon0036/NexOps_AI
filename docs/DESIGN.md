# NexOps AI — Design implementation notes

## Source

The UI follows the Figma Make export in `design-reference/` (TypeScript, Tailwind v4, state-based routing). The live Figma Make link could not be fetched, so the exported code is the reference. `design-reference/` is kept as supplied: it is excluded from ESLint and Prettier and is not built or run.

## Inventory used

| Design element                                                                                    | Implementation                                              |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Color tokens (light + dark), radius 12/20 px, shadows, Manrope, Hind Siliguri for Bangla          | `frontend/src/index.css` (`@theme`)                         |
| Button, Badge, Card, PageHeader, Field/Input/Select/Textarea, Toggle, SearchInput                 | `frontend/src/shared/ui/`                                   |
| Tabs, Segmented, Modal, Drawer, Menu, Toast, Avatar, ProductThumb, Stat, Sparkline                | `frontend/src/shared/ui/`                                   |
| Sidebar (grouped nav, badges, collapse), Topbar (breadcrumbs, Ask AI, theme, account)             | `frontend/src/layouts/`                                     |
| Business (workspace) switcher                                                                     | `frontend/src/layouts/BusinessSwitcher.jsx`                 |
| Overview: KPI tiles, revenue/orders chart, AI insights, recent orders, alerts, inbox              | `features/overview/`, `features/analytics/RevenueChart.jsx` |
| Inbox: conversation list + filters, chat pane, AI reply suggestion, customer panel                | `features/inbox/InboxPage.jsx`                              |
| Auth                                                                                              | Facebook login button and simulated forms                   | Email and password registration and login. Social login and password recovery are deferred. |
| Orders, Products, Customers, Payments (→ Finance), Team, Integrations, Settings, Assistant (→ AI) | `features/<section>/`                                       |

## 2026 visual refresh

Palette: violet `#6F3FFD` (primary), lime `#D2FF57` (accent, backgrounds only: it fails contrast as text on white), lilac `#D295FE` (glows, gradients), ink `#121410` (dark sidebar, dark buttons) on a lavender page background. Type: Manrope. The sidebar is a floating panel that follows the theme (white in light, ink in dark), with a lime pill for the active item. Buttons, tabs and badges are pills; cards are 20 px with a soft violet shadow. `Stat` has a `highlight` variant (violet gradient) for one hero figure per row, and `Button` gains `accent` and `dark` variants.

## Scope decisions (approved by the user)

- Built: the 12 spec routes under `/app/:businessId/…`, plus `/login`, `/register`, `/forgot-password`, `/onboarding`, `/businesses`.
- Mapped: design "Payments" → `/finance`; design "AI Assistant" → `/ai`.
- Left out of navigation for now: Website, Website Builder, Marketing Studio, Content Calendar, Ads Intelligence, Reports, Deliveries.

## Deliberate deviations

| Area              | Design                                           | Implementation and reason                                                                                                                          |
| ----------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text contrast     | `--c-subtle` #94a3b8                             | #67768c (light), #7a879b (dark) to meet WCAG AA 4.5:1 on white/surface.                                                                            |
| Status colors     | success #16a34a, warning #d97706, danger #ef4444 | #15803d, #b45309, #dc2626 so status text meets AA.                                                                                                 |
| Simulated actions | Buttons succeed with toasts and fake delays      | Actions needing later phases use `unavailable`: focusable, `aria-disabled`, reason in tooltip and screen-reader text, never perform an action.     |
| Integrations      | Simulated "Connected" states                     | Nothing is shown as connected. Messenger: "Not connected" (later phase); Qwen: "Not configured"; Instagram/WhatsApp/payments/couriers: "Deferred". |
| AI content        | Generated suggestions and insights               | Hand-written examples labelled "Example, not generated"; Approve & send unavailable; human approval locked on.                                     |
| Metrics           | Hard-coded trend percentages                     | Only trends computed from the sample series are shown (revenue vs previous period).                                                                |
| Onboarding        | Workspace step and simulated tool connections    | Business details and review, followed by a persisted workspace. Channel setup is deferred.                                                         |
| Auth              | Facebook login button and simulated forms        | Email and password registration and login. Social login and password recovery are deferred.                                                        |
| Not built         | Command palette, notifications panel, storefront | Out of Phase 01 scope.                                                                                                                             |
| Routing           | In-memory state routing                          | React Router with URL routes and route-level lazy loading.                                                                                         |
| Language          | TypeScript                                       | JavaScript with JSDoc, per the project stack.                                                                                                      |
| Terminology       | "Workspace"                                      | "Business", matching the multi-tenant data model.                                                                                                  |

## Preview data and roles

Workspace selection, roles, overview counts, team and business settings use the signed-in account data from the API. Onboarding collects business details and asks the user to review them before creation. The selling-channels step is deferred until channel configuration can be saved. The overview shows active members and, for owners, pending invitations. Unavailable commercial metrics have an empty state. Unimplemented operational sections display one fictional shop with a sample-data banner.

## Fidelity status

Compared against the exported source (structure, classes, tokens, copy) and checked in Playwright screenshots at 1440/1024/768/390 px (`screenshots/phase-01/`, git-ignored). The Figma Make prototype itself was not rendered side by side, because running it needs its own dependency install. Visual sign-off by the user is pending.
