import { headers } from "next/headers";
import { getAllChecklistTemplates } from "@/lib/data";
import ChecklistTemplatesSection from "@/components/ChecklistTemplatesSection";
import HelpTip from "@/components/HelpTip";

export const dynamic = "force-dynamic";

export default async function ChecklistTemplatesPage() {
  // Middleware already keeps Viewers off this page; second guard so templates
  // are never fetched or rendered for anyone but an Editor.
  const isEditor = (await headers()).get("x-evo-role") === "editor";
  const templates = isEditor ? await getAllChecklistTemplates() : [];

  return (
    <main className="max-w-2xl mx-auto p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <h1 className="text-xl font-semibold text-navy">Event Template Checklist</h1>
        <HelpTip topic="templates">
          A template is a reusable to-do list, with each due date counted back from the event. Add one from an event&rsquo;s
          checklist, or drop it into a Telegram message under Reminders. Items are copied, so editing a template later
          doesn&rsquo;t change events that already have it. It never changes the Calendar Checklist.
        </HelpTip>
      </div>
      {isEditor && <ChecklistTemplatesSection templates={templates} />}
    </main>
  );
}
