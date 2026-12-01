import type { Metadata } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import NavBar from "@/components/NavBar";
import { EventFilterProvider } from "@/lib/eventFilterContext";
import { UndoProvider } from "@/lib/undo/UndoProvider";
import { RoleProvider } from "@/lib/roleContext";
import { Role } from "@/lib/auth";
import { Suspense } from "react";
import { GeneralNotesPanel } from "@/components/NotesPanels";
import { OnboardingTourProvider } from "@/lib/useOnboardingTour";
import OnboardingTourModal from "@/components/OnboardingTourModal";
import UndoToast from "@/components/UndoToast";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "+EVO Events Calendar",
  description: "TEVO events planning calendar",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Set by middleware.ts from the validated auth cookie — absent on the
  // /login page itself (excluded from the middleware matcher), where the
  // fallback doesn't matter since NavBar renders nothing there. Fail safe:
  // a missing header means Viewer, never Editor.
  const roleHeader = (await headers()).get("x-evo-role") as Role | null;
  const role = roleHeader ?? "viewer";
  // General Notes drawer (top bar) — Editors only; a Viewer never receives the
  // text. Streamed (not awaited here): an awaited query in the layout would hold
  // back the page's own queries behind it, on every load and every refresh.
  const notesPanel =
    roleHeader === "editor" ? (
      <Suspense fallback={null}>
        <GeneralNotesPanel />
      </Suspense>
    ) : null;

  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <RoleProvider role={role}>
          <UndoProvider>
            <EventFilterProvider>
              <OnboardingTourProvider>
                <NavBar notesPanel={notesPanel} />
                {children}
                <OnboardingTourModal />
                <UndoToast />
              </OnboardingTourProvider>
            </EventFilterProvider>
          </UndoProvider>
        </RoleProvider>
      </body>
    </html>
  );
}
