import { getAllLevels } from "@/lib/data";
import ExportForm from "@/components/ExportForm";

export const dynamic = "force-dynamic";

export default async function ExportPage() {
  const levels = await getAllLevels();

  return (
    <main className="max-w-2xl mx-auto p-4 sm:p-6">
      <h1 className="text-display text-navy mb-4">Export Document</h1>
            <ExportForm levels={levels} />
    </main>
  );
}
