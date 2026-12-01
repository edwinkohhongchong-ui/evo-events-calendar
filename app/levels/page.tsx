import { getAllLevels } from "@/lib/data";
import LevelsTable from "@/components/LevelsTable";
import HelpTip from "@/components/HelpTip";

export const dynamic = "force-dynamic";

export default async function LevelsPage() {
  const levels = await getAllLevels();

  return (
    <main className="max-w-4xl mx-auto p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <h1 className="text-xl font-semibold text-navy">Categories</h1>
        <HelpTip topic="categories">
          Categories appear in the calendar legend, the Add Event form and the list under the calendar. A category that
          events still use can&rsquo;t be deleted.
        </HelpTip>
      </div>
      <LevelsTable levels={levels} />
    </main>
  );
}
