import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { queryClient } from "./store";
import { applyStartPalette } from "./appearance";
// NASA Horizon Design System (HDS Core on USWDS): components and tokens, then the data-viz palette, then ours
import "@nasa-hds/core/css";
import "@nasa-hds/core/css/dataviz";
// The app's own styles, in cascade order (all in the "site" layer, after the design system's layers)
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/pages.css";
import "./styles/responsive.css";
import "./styles/theme.css";
import "./styles/layout.css";
import "./motion.css";   // motion mechanics, after the tokens it uses
// The colour themes, after the tokens they replace: Deep Space (the default), NASA Classic and Paper, then the colour
// variants built on Deep Space
import "./palettes/space.css";
import "./palettes/classic.css";
import "./palettes/paper.css";
import "./palettes/variants.css";

// The default theme before the first paint, then the person's saved choice (from this browser's cache, if it has one)
applyStartPalette();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
