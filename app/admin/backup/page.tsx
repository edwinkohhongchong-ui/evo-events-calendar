import HelpTip from "@/components/HelpTip";
import { buttonClass } from "@/components/ui/Button";
import { DownloadIcon } from "@/components/icons";

export const dynamic = "force-dynamic";

export default function BackupPage() {
  return (
    <main className="max-w-4xl mx-auto p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <h1 className="text-xl font-semibold text-navy">Backup</h1>
        <HelpTip topic="backup">
          One technical file with every row from every table (events, seasons, holidays, categories, checklists, notes,
          reminders and more), for restoring data. It isn&rsquo;t meant to be read; use Export for a readable list.
        </HelpTip>
      </div>
      <div className="rounded-card bg-surface p-5">
        <p className="mb-4 text-body text-ink-2">Keep the file somewhere safe.</p>
        <p className="mb-4 rounded-ctl bg-fill p-3 text-body text-ink">
          If a table can&rsquo;t be read, the file says <code>&quot;partial&quot;: true</code> and lists it under{" "}
          <code>&quot;skipped&quot;</code>. A partial file is not a full backup.
        </p>
        <a href="/api/admin/backup" className={buttonClass("primary", "md")}>
          <DownloadIcon className="!h-[18px] !w-[18px]" />
          Download full backup (JSON)
        </a>
      </div>
    </main>
  );
}
