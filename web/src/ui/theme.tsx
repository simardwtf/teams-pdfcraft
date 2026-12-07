import { useEffect, useState, type ReactNode } from "react";
import {
  FluentProvider,
  teamsDarkTheme,
  teamsHighContrastTheme,
  teamsLightTheme,
  type Theme,
} from "@fluentui/react-components";
import { app } from "@microsoft/teams-js";
import { toTeamsTheme, type TeamsTheme } from "../teams";

const THEMES: Record<TeamsTheme, Theme> = {
  default: teamsLightTheme,
  dark: teamsDarkTheme,
  contrast: teamsHighContrastTheme,
};

/** Fluent v9 provider following the Teams theme, including live theme changes. */
export function TeamsFluentProvider({ initialTheme, children }: { initialTheme?: string; children: ReactNode }) {
  const [theme, setTheme] = useState<TeamsTheme>(toTeamsTheme(initialTheme));

  useEffect(() => setTheme(toTeamsTheme(initialTheme)), [initialTheme]);

  useEffect(() => {
    if (!initialTheme || !app.isInitialized()) return;
    app.registerOnThemeChangeHandler((next) => setTheme(toTeamsTheme(next)));
  }, [initialTheme]);

  return (
    <FluentProvider theme={THEMES[theme]} style={{ height: "100%", background: "transparent" }}>
      {children}
    </FluentProvider>
  );
}
