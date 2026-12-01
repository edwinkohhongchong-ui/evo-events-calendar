import { getAllChecklist, getEventOptions, getAllSeasons } from "@/lib/data";
import Link from "next/link";
import ChecklistTable from "@/components/ChecklistTable";
import HelpTip from "@/components/HelpTip";

export const dynamic = "force-dynamic";

export default async function ChecklistPage() {
  const [checklist, eventOptions, seasons] = await Promise.all([
    getAllChecklist(),
    getEventOptions(),
    getAllSeasons(),
  ]);

  return (
    <main className="max-w-5xl mx-auto p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold text-navy">Calendar Checklist</h1>
        <HelpTip topic="Calendar Checklist">
          Your year-planning list. Use the colored status on a row to change it quickly, or click the row to edit.
          &ldquo;Check Calendar&rdquo; marks linked items Done when their event is scheduled, and Not Started when it is gone.
        </HelpTip>
      </div>
      <Link href="/checklist-templates" className="mb-4 inline-block text-body font-medium text-navy hover:underline coarse:py-3">
        Event Template Checklist &rarr;
      </Link>
      <ChecklistTable checklist={checklist} eventOptions={eventOptions} seasons={seasons} />
    </main>
  );
}
