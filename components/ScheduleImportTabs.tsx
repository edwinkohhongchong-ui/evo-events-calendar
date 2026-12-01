"use client";

import { useState } from "react";
import HelpTip from "./HelpTip";
import ScheduleImportUploader from "./ScheduleImportUploader";
import ExcelImportUploader from "./ExcelImportUploader";

type Mode = "word" | "excel";

const WORD_TIPS = [
  "Each row is marked New, Changed or Unchanged, with anything that needs a second look flagged beside it.",
  "Untick any row you don't want. Click Edit to fix its name, category, dates or notes.",
  "Rows with a red \"Fix first\" note (for example an end date before the start date) can't be ticked until you correct them.",
  "After Apply, Undo reverses the whole import in one step.",
];

const EXCEL_TIPS = [
  "The app reads every month sheet and the Checklist sheet, and shows what is new, changed or already in the calendar.",
  "Rows are grouped by month. Use the month strip to tick a whole month or jump to it.",
  "Events need a category. Pick one in the row, or use \"Set category\" to give it to every new event that has none.",
  "Rows marked \"Possible duplicate\" or \"Matched by name\" start unticked. Check them before ticking.",
  "A big import is saved in batches, and Undo reverses the whole import in one step.",
];

function ImportHint({ lead, topic, tips }: { lead: string; topic: string; tips: string[] }) {
  return (
    <p className="mb-3 flex items-center gap-1.5 text-body text-ink-2">
      {lead}
      <HelpTip topic={topic}>
        <ul className="flex list-disc flex-col gap-1.5 pl-4">
          {tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </HelpTip>
    </p>
  );
}

const OPTIONS: Array<{ mode: Mode; label: string }> = [
  { mode: "word", label: "Word document" },
  { mode: "excel", label: "Excel calendar" },
];

// Both flows stay mounted so switching back keeps a half-reviewed preview.
export default function ScheduleImportTabs() {
  const [mode, setMode] = useState<Mode>("word");
  return (
    <div>
      <div role="tablist" aria-label="What to import" className="mb-4 inline-flex rounded-pill bg-fill p-1">
        {OPTIONS.map((o) => (
          <button
            key={o.mode}
            type="button"
            role="tab"
            id={`import-tab-${o.mode}`}
            aria-selected={mode === o.mode}
            aria-controls={`import-panel-${o.mode}`}
            onClick={() => setMode(o.mode)}
            className={`min-h-[32px] rounded-pill px-4 text-body font-medium transition-colors duration-fast coarse:min-h-[44px] ${
              mode === o.mode ? "bg-navy text-white" : "text-ink-2 hover:text-ink"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="import-panel-word" aria-labelledby="import-tab-word" hidden={mode !== "word"}>
        <ImportHint lead="Upload the yearly education schedule (.docx, up to 5 MB) and review before anything is saved." topic="importing a Word schedule" tips={WORD_TIPS} />
        <ScheduleImportUploader />
      </div>
      <div role="tabpanel" id="import-panel-excel" aria-labelledby="import-tab-excel" hidden={mode !== "excel"}>
        <ImportHint lead="Upload the old events calendar (.xlsx, up to 5 MB) and review before anything is saved." topic="importing an Excel calendar" tips={EXCEL_TIPS} />
        <ExcelImportUploader />
      </div>
    </div>
  );
}
