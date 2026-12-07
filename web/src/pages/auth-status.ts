/** Plain-DOM status line for the small auth windows (no React needed there). */
export function showAuthStatus(text: string): void {
  const el = document.getElementById("status");
  if (el) el.textContent = text;
}
