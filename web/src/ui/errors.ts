import {
  describeGraphError,
  GraphError,
  SaveNameExhaustedError,
  SaveNameTooLongError,
  SourceChangedWhileOpeningError,
} from "../graph";
import { PdfValidationError } from "../pdf-safety";

export interface ShownError {
  title: string;
  message: string;
}

/** Title + sentence for any error the tab shows. Graph errors keep their HTTP status. */
export function describeError(error: unknown): ShownError {
  if (error instanceof PdfValidationError) {
    switch (error.reason) {
      case "too-large":
        return { title: "File too large", message: error.message };
      case "not-pdf":
      case "empty":
        return { title: "Not a PDF", message: error.message };
      default:
        return { title: "Unreadable file", message: error.message };
    }
  }
  if (error instanceof GraphError) {
    const title = error.kind === "network" ? "Network error" : `Microsoft Graph error (HTTP ${error.status})`;
    return { title, message: describeGraphError(error) };
  }
  if (error instanceof SaveNameExhaustedError || error instanceof SaveNameTooLongError) {
    return { title: "Could not save", message: error.message };
  }
  if (error instanceof SourceChangedWhileOpeningError) return { title: "File changed", message: error.message };
  return { title: "Something went wrong", message: error instanceof Error ? error.message : String(error) };
}
