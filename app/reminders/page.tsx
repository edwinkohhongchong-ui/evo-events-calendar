import type { ComponentProps } from "react";
import { headers } from "next/headers";
import { getAllChecklistTemplates, getAllLevels, getAllReminderTemplates, getOpenChecklistRows } from "@/lib/data";
import { readAllDigests } from "@/lib/telegramDigestStore";
import RemindersForm from "@/components/RemindersForm";
import Link from "next/link";
import TelegramDigestPanel from "@/components/TelegramDigestPanel";
import RemindersTabs from "@/components/RemindersTabs";
import InstructionsPanel from "@/components/InstructionsPanel";

export const dynamic = "force-dynamic";

const DIGEST_INSTRUCTIONS = [
  "Click \"Add digest\", then pick the days, what to cover, which events to list, and whether to add the planning check for \"Big event\"s. The preview updates as you go.",
  "\"Edit the message\" changes only the next send. \"Skip the next send\" holds one back. \"Send now\" posts it straight away.",
  "Sends go out around 7:30pm Singapore time. Until you add a digest, the default Sunday message is sent.",
];

const REMINDER_INSTRUCTIONS = [
  "Pick a template or stay on Freeform, tick the events to include, then click \"Open in Telegram\" and send it yourself.",
  "Your edits to the Message stay until you click \"Reset to auto-generated\".",
  "\"Add Template\" saves the current handle, intro and day range for next time.",
  "Event checklist templates are edited under ☰ → Checklists → Event Template Checklist. They never update the Calendar Checklist.",
];

export default async function RemindersPage() {
  // Middleware already keeps Viewers off /reminders; this is a second guard so
  // checklist templates are never fetched or rendered for anyone but an Editor.
  const isEditor = (await headers()).get("x-evo-role") === "editor";
  const [templates, checklistTemplates, openChecklistRows, digests, levels] = await Promise.all([
    getAllReminderTemplates(),
    isEditor ? getAllChecklistTemplates() : Promise.resolve([]),
    isEditor ? getOpenChecklistRows() : Promise.resolve([]),
    isEditor ? readAllDigests().catch(() => null) : Promise.resolve(null),
    isEditor ? getAllLevels() : Promise.resolve([]),
  ]);

  const digestContent = (
    <>
      <InstructionsPanel lines={DIGEST_INSTRUCTIONS} label="How scheduled digests work" />
      <TelegramDigestPanel initial={digests} levels={levels} />
    </>
  );

  const remindersContent = (
    <div className="flex flex-col gap-6">
      <InstructionsPanel lines={REMINDER_INSTRUCTIONS} label="How reminders work" />
      <RemindersForm templates={templates} checklistTemplates={checklistTemplates} openChecklistRows={openChecklistRows} />
      {isEditor && (
        <div className="rounded-card bg-surface p-4">
          <Link href="/checklist-templates" className="inline-block text-body font-medium text-navy hover:underline coarse:py-3">
            Open Event Template Checklist &rarr;
          </Link>
        </div>
      )}
    </div>
  );

  const tabs: ComponentProps<typeof RemindersTabs>["tabs"] = [];
  if (isEditor) {
    tabs.push({
      id: "digest",
      label: "Scheduled Digest",
      title: "Scheduled Digest",
      description: "Posted to the Telegram group automatically.",
      content: digestContent,
    });
  }
  tabs.push({
    id: "reminders",
    label: "Reminders",
    title: "Reminders",
    description: "Draft a message, then send it yourself from Telegram.",
    content: remindersContent,
  });

  return (
    <main className="max-w-2xl mx-auto p-4 sm:p-6">
      <h1 className="text-xl font-semibold text-navy mb-4">Reminders</h1>
      <RemindersTabs tabs={tabs} />
    </main>
  );
}
